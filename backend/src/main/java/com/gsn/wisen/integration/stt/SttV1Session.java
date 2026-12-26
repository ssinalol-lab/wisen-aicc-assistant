package com.gsn.wisen.integration.stt;

import com.gsn.wisen.call.CallService;
import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.integration.Breaker;
import com.gsn.wisen.integration.LinkSettings;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/**
 * POC 연동 서버 실시간 STT (WS /v1/stt, 상담 분석 API 명세서 0.0.1 4.6). 통화 하나 = 세션 하나 (스테레오, 채널 = 화자).
 * <pre>
 * 1 연결          wss://host/v1/stt   헤더 X-API-Key (서버용 키)
 * 2 start (Text) → {type:"start", sample_rate, channels:2, lang:"ko", customer_channel:left|right, key:통화 ID}
 * 3 ready (Text) ←
 * 4 오디오 (Binary) → PCM16 LE 2채널 인터리브(L,R,…), 100ms 단위, 실시간 속도(배속)
 * 5 final (Text) ← {start, end, speaker:customer|agent, text}   발화가 끝날 때마다 (완료 순서). partial {speaker, text} 는 명세에 없지만 오면 중간 자막으로 표시
 * 6 end   (Text) → {type:"end"}
 * 7 done  (Text) ← {duration, segments[], failed_segments, skipped_segments} 뒤 서버가 닫음 (1000)
 *   error (Text) ← {message} 뒤 닫힘. 종료 코드 1008 인증·파라미터, 1013 동시 세션 한도(키당 4), 1001 30초 무입력, 1009 60분 초과
 * </pre>
 * 녹취 WAV 의 채널 0 → L, 1 → R 로 그대로 보내고, 고객이 어느 쪽인지는 customer_channel 로 알린다 (Amazon Connect 녹취: 0 = 고객 → left).
 * 모노 녹취는 고객 채널에 넣고 반대쪽은 무음으로 채운다 (화자 구분 불가).
 * 지연: final 의 end(초)에 해당하는 100ms 패킷을 보낸 시각부터 final 을 받은 시각까지.
 */
final class SttV1Session implements WebSocket.Listener {
    private static final Logger log = LoggerFactory.getLogger(SttV1Session.class);
    static final int CHUNK_MS = 100;

    final CallService.Session s; final WavAudio audio; final double speed; final LinkSettings.Poc cfg;
    private final CallService calls; private final ObjectMapper json; private final Breaker breaker; private final ScheduledExecutorService pacer; private final Runnable onDone;
    private final int per, frames, custSrc, agSrc; private final boolean mono, custLeft; private final long[] sent; final long t0 = System.currentTimeMillis();
    private final StringBuilder buf = new StringBuilder();
    private final CompletableFuture<Boolean> ready = new CompletableFuture<>(), done = new CompletableFuture<>();
    private final VoiceDots custDots, agDots;
    private volatile WebSocket ws; private volatile ScheduledFuture<?> task; volatile int idx; volatile boolean stopped, finished; private volatile boolean ending; int finals;

    SttV1Session(CallService.Session s, WavAudio src, double speed, LinkSettings.Poc cfg, CallService calls, ObjectMapper json, Breaker breaker, ScheduledExecutorService pacer, Runnable onDone) {
        this.s = s; this.speed = speed; this.cfg = cfg; this.calls = calls; this.json = json; this.breaker = breaker; this.pacer = pacer; this.onDone = onDone;
        this.audio = src.resample(cfg.sampleRate());
        this.per = cfg.sampleRate() * CHUNK_MS / 1000; this.frames = audio.pcm()[0].length;
        this.mono = audio.channels() < 2; this.custLeft = !"right".equals(cfg.customerChannel());
        // 스테레오: 채널 0 = L, 1 = R. 모노: 고객 쪽에 넣는다.
        this.custSrc = mono ? 0 : (custLeft ? 0 : 1); this.agSrc = mono ? -1 : (custLeft ? 1 : 0);
        this.sent = new long[(frames + per - 1) / per];
        // 모노는 고객 쪽에만 표시
        this.custDots = new VoiceDots(calls, s, "c", audio.sampleRate()); this.agDots = mono ? null : new VoiceDots(calls, s, "a", audio.sampleRate());
    }

    int packets() { return sent.length; }
    boolean mono() { return mono; }

    void open(HttpClient http) {
        WebSocket.Builder b = http.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(5));
        if (cfg.apiKey() != null && !cfg.apiKey().isBlank()) b.header("X-API-Key", cfg.apiKey().trim());
        b.buildAsync(URI.create(cfg.wsUrl()), this).whenComplete((w, e) -> {
            if (e != null) { breaker.fail(System.currentTimeMillis() - t0, e); calls.engineNotice(s, "STT 연결 실패: " + rootMsg(e)); finish(); return; }
            ws = w;
            Map<String, Object> st = new LinkedHashMap<>();
            st.put("type", "start"); st.put("sample_rate", cfg.sampleRate()); st.put("channels", 2); st.put("lang", "ko");
            st.put("customer_channel", custLeft ? "left" : "right"); st.put("key", s.id);
            w.sendText(json.writeValueAsString(st), true);
            ready.orTimeout(5000, TimeUnit.MILLISECONDS).whenComplete((ok, ex) -> {
                if (ex != null || !Boolean.TRUE.equals(ok)) {
                    if (!finished) { breaker.fail(System.currentTimeMillis() - t0, ex); calls.engineNotice(s, "STT start 에 ready 응답이 없습니다 (5초)"); }
                    close(); finish(); return;
                }
                calls.timing(s, "STT 연결·start→ready", System.currentTimeMillis() - t0, 1000);
                pace();
            });
        });
    }

    @Override public void onOpen(WebSocket w) { w.request(1); }

    @Override public CompletionStage<?> onText(WebSocket w, CharSequence data, boolean last) {
        buf.append(data);
        if (last) { String m = buf.toString(); buf.setLength(0); try { onMessage(json.readTree(m)); } catch (Exception e) { log.warn("STT 메시지 해석 실패: {}", e.getMessage()); } }
        w.request(1); return null;
    }

    @Override public CompletionStage<?> onClose(WebSocket w, int code, String reason) {
        if (code != WebSocket.NORMAL_CLOSURE || !done.isDone()) {
            String why = switch (code) {
                case 1008 -> "인증 실패 또는 잘못된 파라미터 (API Key 확인)"; case 1013 -> "동시 세션 한도(키당 4개) 초과 또는 STT 처리 지연";
                case 1001 -> "30초 동안 음성이 오지 않음"; case 1009 -> "최대 세션 길이(60분) 초과"; case 1000 -> "서버가 done 전에 닫음"; default -> "코드 " + code;
            };
            calls.engineNotice(s, "STT 세션 종료: " + why + (reason == null || reason.isBlank() ? "" : " (" + reason + ")"));
            if (code != 1000) breaker.fail(0, new RuntimeException("close " + code + " " + why));
        }
        ready.complete(false); done.complete(false); finish(); return null;
    }

    @Override public void onError(WebSocket w, Throwable e) {
        breaker.fail(0, e); calls.engineNotice(s, "STT 연결 오류: " + rootMsg(e));
        ready.complete(false); done.complete(false); finish();
    }

    private void onMessage(JsonNode m) {
        switch (m.path("type").asText()) {
            case "ready" -> ready.complete(true);
            case "final" -> fin(m);
            // 명세 0.0.1 에는 없음. 서버가 {type:"partial", speaker, text} 를 보내면 화면 중간 자막으로만 쓴다 (분석은 final 만)
            case "partial" -> { String x = m.path("text").asText("").trim(); if (!x.isEmpty()) calls.partial(s, "agent".equals(m.path("speaker").asText()) ? "a" : "c", x); }
            case "done" -> {
                int f = m.path("failed_segments").asInt(0), k = m.path("skipped_segments").asInt(0);
                if (f > 0) calls.engineNotice(s, "STT 인식 실패 구간 " + f + "개 (결과에서 빠짐)");
                calls.timing(s, "STT done (구간 " + m.path("segments").size() + " · 건너뜀 " + k + ")", System.currentTimeMillis() - t0, 0);
                done.complete(true);
            }
            case "error" -> { calls.engineNotice(s, "STT 오류: " + m.path("message").asText("")); breaker.fail(0, new RuntimeException(m.path("message").asText("error"))); }
            default -> {}
        }
    }

    private void fin(JsonNode t) {
        String text = t.path("text").asText("").trim(); if (text.isEmpty()) return;
        String role = "agent".equals(t.path("speaker").asText()) ? "a" : "c";
        long now = System.currentTimeMillis(); double endSec = t.path("end").asDouble(-1);
        int k = endSec < 0 ? idx - 1 : (int) Math.min(sent.length - 1, Math.max(0, Math.ceil(endSec * 1000 / CHUNK_MS) - 1));
        long at = k >= 0 && sent[k] > 0 ? sent[k] : now; long lat = Math.max(0, now - at);
        breaker.ok(lat);
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put("sttMs", lat); extra.put("audioMs", Map.of("start", Math.round(t.path("start").asDouble(-1) * 1000), "end", Math.round(endSec * 1000)));
        int no; synchronized (this) { no = ++finals; }
        calls.timing(s, "STT 확정 #" + no + " (" + ("a".equals(role) ? "상담사" : "고객") + ")", lat, 1500);
        String why = suspect(role, t.path("start").asDouble(-1), endSec, text);
        if (why != null) { extra.put("sttSuspect", why); log.info("STT 인식 의심 {} #{}: {} ({}자)", s.id, no, why, text.length()); }
        if ("c".equals(role)) custDots.reset(); else if (agDots != null) agDots.reset();
        calls.segment(s, new Line(role, text), "WiseN STT (POC)", extra);
    }

    /**
     * 말이 없는 구간에서 STT 가 만들어 낸 문장(할루시네이션)을 녹취 음량으로 거른다.
     * 그 구간 화자 채널이 거의 무음(-50 dBFS 미만)이거나, 소리 길이에 비해 글자가 너무 많으면(초당 15자 초과) 의심.
     */
    String suspect(String role, double st, double en, String text) {
        if (st < 0 || en <= st) return null;
        int src = "a".equals(role) && agSrc >= 0 ? agSrc : custSrc; short[] p = audio.pcm()[src];
        int rate = audio.sampleRate(), a = (int) Math.max(0, Math.floor(st * rate)), b = (int) Math.min(p.length, Math.ceil(en * rate));
        if (b - a < rate / 20) return null;
        double sum = 0; for (int i = a; i < b; i++) sum += (double) p[i] * p[i];
        double db = 20 * Math.log10(Math.sqrt(sum / (b - a)) / 32768 + 1e-9);
        double cps = text.replaceAll("\\s", "").length() / (en - st);
        if (db < -50) return String.format("무음 구간 인식 (%.0f dBFS)", db);
        if (cps > 15 && text.length() > 30) return String.format("소리 길이에 비해 글자가 많음 (초당 %.0f자)", cps);
        return null;
    }

    /** 100ms 패킷: PCM16 LE, L·R 인터리브. 마지막 패킷은 0으로 채운다. */
    ByteBuffer packet(int i) {
        ByteBuffer b = ByteBuffer.allocate(per * 4).order(ByteOrder.LITTLE_ENDIAN);
        short[] c = audio.pcm()[custSrc], a = agSrc < 0 ? null : audio.pcm()[agSrc];
        for (int f = i * per, e = f + per; f < e; f++) {
            short cv = f < frames ? c[f] : 0, av = a != null && f < frames ? a[f] : 0;
            if (custLeft) { b.putShort(cv); b.putShort(av); } else { b.putShort(av); b.putShort(cv); }
        }
        // 바이트는 LE 로 채우고, 보낼 때는 버퍼 순서를 기본(BIG_ENDIAN)으로 돌린다.
        // JDK WebSocket 은 마스킹할 때 버퍼의 byte order 를 따라 읽어 LE 버퍼면 프레임이 깨진다 (4바이트 단위로 뒤집힘).
        return b.flip().order(ByteOrder.BIG_ENDIAN);
    }

    private void pace() {
        long period = Math.max(10, Math.round(CHUNK_MS / speed));
        task = pacer.scheduleAtFixedRate(() -> {
            try {
                if (stopped || finished) { task.cancel(false); return; }
                int i = idx;
                if (i >= sent.length) { task.cancel(false); end(); return; }
                ws.sendBinary(packet(i), true).join();
                sent[i] = System.currentTimeMillis(); idx = i + 1;
                custDots.feed(audio.pcm()[custSrc], i * per, (i + 1) * per); if (agDots != null) agDots.feed(audio.pcm()[agSrc], i * per, (i + 1) * per);
                if (i % (1000 / CHUNK_MS) == 0) calls.recordingProgress(s, (i + 1) * CHUNK_MS / 1000.0);
            } catch (Exception e) { log.warn("STT 송출 실패: {}", e.getMessage()); if (task != null) task.cancel(false); calls.engineNotice(s, "STT 음성 전송 실패: " + rootMsg(e)); close(); finish(); }
        }, 0, period, TimeUnit.MILLISECONDS);
    }

    /** end 를 보내고 done(남은 구간 처리 완료)을 기다린다. 서버가 done 뒤 연결을 닫는다. */
    void end() {
        if (ending) return; ending = true;
        WebSocket w = ws; if (w == null) { finish(); return; }
        try { w.sendText("{\"type\":\"end\"}", true); } catch (Exception e) { finish(); return; }
        done.orTimeout(15_000, TimeUnit.MILLISECONDS).whenComplete((ok, ex) -> {
            if (ex != null) calls.engineNotice(s, "STT done 응답 없음 (15초)");
            close(); finish();
        });
    }

    void stop() { stopped = true; if (task != null) task.cancel(false); if (ws != null) end(); else finish(); }

    private void close() { try { WebSocket w = ws; if (w != null && !w.isOutputClosed()) w.sendClose(WebSocket.NORMAL_CLOSURE, ""); } catch (Exception ignored) {} }

    private synchronized void finish() {
        if (finished) return; finished = true;
        if (task != null) task.cancel(false);
        custDots.end(); if (agDots != null) agDots.end();
        onDone.run();
    }

    double sentSeconds() { return idx * CHUNK_MS / 1000.0; }

    static String rootMsg(Throwable e) { Throwable t = e; while (t.getCause() != null && t.getCause() != t) t = t.getCause(); return t.getClass().getSimpleName() + (t.getMessage() == null ? "" : ": " + t.getMessage()); }
}
