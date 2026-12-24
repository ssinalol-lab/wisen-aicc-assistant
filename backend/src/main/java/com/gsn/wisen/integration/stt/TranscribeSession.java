package com.gsn.wisen.integration.stt;

import com.gsn.wisen.call.CallService;
import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.integration.Breaker;
import com.gsn.wisen.integration.LinkSettings;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.*;
import java.util.zip.CRC32;

/**
 * Amazon Transcribe 실시간 스트리밍 (StartStreamTranscription, WebSocket). 통화 하나 = 세션 하나 (2채널, 채널 = 화자).
 * <pre>
 * 1 연결   wss://transcribestreaming.{region}.amazonaws.com:8443/stream-transcription-websocket?language-code=ko-KR&amp;media-encoding=pcm
 *          &amp;sample-rate=8000&amp;enable-channel-identification=true&amp;number-of-channels=2 … + SigV4 서명(쿼리, 서비스 transcribe, 5분 유효)
 * 2 오디오 → 이벤트 스트림 메시지(:message-type=event, :event-type=AudioEvent) 안에 PCM16 LE 2채널 인터리브, 100ms 단위, 실시간 속도(배속)
 * 3 결과   ← TranscriptEvent {Transcript:{Results:[{ChannelId:ch_0|ch_1, IsPartial, StartTime, EndTime, Alternatives:[{Transcript, Items[]}]}]}}
 * 4 끝     → 빈 AudioEvent. 남은 결과를 보낸 뒤 서버가 닫는다.
 *   오류   ← :message-type=exception (BadRequest·LimitExceeded·…) 뒤 닫힘
 * </pre>
 * 인증: 백엔드 환경 변수 AWS_ACCESS_KEY_ID · AWS_SECRET_ACCESS_KEY (· AWS_SESSION_TOKEN). 키는 화면·DB·로그에 남기지 않는다.
 * 한국어(ko-KR)는 Transcribe 의 개인정보 Redaction 을 지원하지 않으므로 마스킹은 WiseN 이 결과에 적용한다.
 */
public final class TranscribeSession implements WebSocket.Listener {
    private static final Logger log = LoggerFactory.getLogger(TranscribeSession.class);
    static final int CHUNK_MS = 100;
    static final String LABEL = "Amazon Transcribe";

    final CallService.Session s; final WavAudio audio; final double speed; final LinkSettings.Aws cfg;
    private final CallService calls; private final ObjectMapper json; private final Breaker breaker; private final ScheduledExecutorService pacer; private final Runnable onDone;
    private final int per, frames, custSrc, agSrc; private final boolean mono, custLeft; private final long[] sent; final long t0 = System.currentTimeMillis();
    private final ByteArrayOutputStream rx = new ByteArrayOutputStream();
    private final CompletableFuture<Boolean> closed = new CompletableFuture<>();
    private volatile WebSocket ws; private volatile ScheduledFuture<?> task; volatile int idx; volatile boolean stopped, finished; private volatile boolean ending, firstResult; int finals;

    TranscribeSession(CallService.Session s, WavAudio src, double speed, LinkSettings.Aws cfg, CallService calls, ObjectMapper json, Breaker breaker, ScheduledExecutorService pacer, Runnable onDone) {
        this.s = s; this.speed = speed; this.cfg = cfg; this.calls = calls; this.json = json; this.breaker = breaker; this.pacer = pacer; this.onDone = onDone;
        this.audio = src.resample(cfg.sampleRate());
        this.per = cfg.sampleRate() * CHUNK_MS / 1000; this.frames = audio.pcm()[0].length;
        this.mono = audio.channels() < 2; this.custLeft = !"right".equals(cfg.customerChannel());
        this.custSrc = mono ? 0 : (custLeft ? 0 : 1); this.agSrc = mono ? -1 : (custLeft ? 1 : 0);
        this.sent = new long[(frames + per - 1) / per];
    }

    boolean mono() { return mono; }

    void open(HttpClient http) {
        URI uri;
        try { uri = presign(cfg, !mono, ZonedDateTime.now(ZoneOffset.UTC)); }
        catch (Exception e) { calls.engineNotice(s, "Amazon Transcribe 서명 실패: " + SttV1Session.rootMsg(e)); finish(); return; }
        http.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(5)).buildAsync(uri, this).whenComplete((w, e) -> {
            if (e != null) { breaker.fail(System.currentTimeMillis() - t0, e); calls.engineNotice(s, "Amazon Transcribe 연결 실패: " + SttV1Session.rootMsg(e) + " (키·권한·리전 확인)"); finish(); return; }
            ws = w;
            calls.timing(s, "Transcribe 연결 (" + cfg.region() + ")", System.currentTimeMillis() - t0, 1000);
            pace();
        });
    }

    // ---------- 수신 ----------
    @Override public void onOpen(WebSocket w) { w.request(1); }

    @Override public CompletionStage<?> onBinary(WebSocket w, ByteBuffer data, boolean last) {
        byte[] b = new byte[data.remaining()]; data.get(b); rx.write(b, 0, b.length);
        if (last) { byte[] m = rx.toByteArray(); rx.reset(); try { onEvent(m); } catch (Exception e) { log.warn("Transcribe 메시지 해석 실패: {}", e.getMessage()); } }
        w.request(1); return null;
    }

    @Override public CompletionStage<?> onClose(WebSocket w, int code, String reason) {
        if (!ending || code != WebSocket.NORMAL_CLOSURE) {
            calls.engineNotice(s, "Amazon Transcribe 세션 종료: 코드 " + code + (reason == null || reason.isBlank() ? "" : " (" + reason + ")"));
            if (code != WebSocket.NORMAL_CLOSURE) breaker.fail(0, new RuntimeException("close " + code));
        }
        closed.complete(true); finish(); return null;
    }

    @Override public void onError(WebSocket w, Throwable e) {
        breaker.fail(0, e); calls.engineNotice(s, "Amazon Transcribe 연결 오류: " + SttV1Session.rootMsg(e));
        closed.complete(false); finish();
    }

    private void onEvent(byte[] m) {
        EventMessage ev = EventMessage.decode(m);
        String mt = ev.headers.getOrDefault(":message-type", "");
        if ("exception".equals(mt) || "error".equals(mt)) {
            String type = ev.headers.getOrDefault(":exception-type", ev.headers.getOrDefault(":error-code", "오류"));
            String msg = new String(ev.payload, StandardCharsets.UTF_8);
            try { JsonNode j = json.readTree(msg); msg = j.path("Message").asText(j.path("message").asText(msg)); } catch (Exception ignored) {}
            calls.engineNotice(s, "Amazon Transcribe " + type + ": " + msg);
            breaker.fail(0, new RuntimeException(type));
            return;
        }
        if (!"TranscriptEvent".equals(ev.headers.get(":event-type"))) return;
        JsonNode results = json.readTree(new String(ev.payload, StandardCharsets.UTF_8)).path("Transcript").path("Results");
        for (JsonNode r : results) result(r);
    }

    private void result(JsonNode r) {
        JsonNode alt = r.path("Alternatives").path(0);
        String text = alt.path("Transcript").asText("").trim(); if (text.isEmpty()) return;
        if (!firstResult) { firstResult = true; calls.timing(s, "Transcribe 첫 결과", System.currentTimeMillis() - t0, 3000); }
        String ch = r.path("ChannelId").asText("ch_0");
        boolean left = !"ch_1".equals(ch);
        String role = mono ? "c" : (left == custLeft ? "c" : "a");
        if (r.path("IsPartial").asBoolean(false)) { calls.partial(s, role, text); return; }
        long now = System.currentTimeMillis(); double st = r.path("StartTime").asDouble(-1), endSec = r.path("EndTime").asDouble(-1);
        int k = endSec < 0 ? idx - 1 : (int) Math.min(sent.length - 1, Math.max(0, Math.ceil(endSec * 1000 / CHUNK_MS) - 1));
        long at = k >= 0 && sent[k] > 0 ? sent[k] : now; long lat = Math.max(0, now - at);
        breaker.ok(lat);
        Map<String, Object> extra = new LinkedHashMap<>();
        extra.put("sttMs", lat); extra.put("audioMs", Map.of("start", Math.round(st * 1000), "end", Math.round(endSec * 1000)));
        double conf = 0; int nc = 0; for (JsonNode it : alt.path("Items")) if (it.has("Confidence") && "pronunciation".equals(it.path("Type").asText())) { conf += it.path("Confidence").asDouble(); nc++; }
        if (nc > 0) extra.put("confidence", Math.round(conf / nc * 1000) / 1000.0);
        int no; synchronized (this) { no = ++finals; }
        calls.timing(s, "STT 확정 #" + no + " (" + ("a".equals(role) ? "상담사" : "고객") + ")", lat, 1500);
        String why = suspect(role, st, endSec, text);
        if (why != null) extra.put("sttSuspect", why);
        calls.segment(s, new Line(role, text), LABEL, extra);
    }

    /** 말이 없는 구간에서 만들어 낸 문장을 녹취 음량으로 거른다 (WiseN STT 와 같은 기준). */
    private String suspect(String role, double st, double en, String text) {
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

    // ---------- 송신 ----------
    /** 100ms 오디오: 2채널이면 L·R 인터리브(채널 0 = L), 모노면 고객 채널만. PCM16 LE. */
    byte[] pcm(int i) {
        int ch = mono ? 1 : 2;
        ByteBuffer b = ByteBuffer.allocate(per * 2 * ch).order(ByteOrder.LITTLE_ENDIAN);
        short[] c = audio.pcm()[custSrc], a = agSrc < 0 ? null : audio.pcm()[agSrc];
        for (int f = i * per, e = f + per; f < e; f++) {
            short cv = f < frames ? c[f] : 0;
            if (mono) { b.putShort(cv); continue; }
            short av = a != null && f < frames ? a[f] : 0;
            if (custLeft) { b.putShort(cv); b.putShort(av); } else { b.putShort(av); b.putShort(cv); }
        }
        return b.array();
    }

    private void pace() {
        long period = Math.max(10, Math.round(CHUNK_MS / speed));
        task = pacer.scheduleAtFixedRate(() -> {
            try {
                if (stopped || finished) { task.cancel(false); return; }
                int i = idx;
                if (i >= sent.length) { task.cancel(false); end(); return; }
                ws.sendBinary(ByteBuffer.wrap(EventMessage.audio(pcm(i))), true).join();
                sent[i] = System.currentTimeMillis(); idx = i + 1;
                if (i % (1000 / CHUNK_MS) == 0) calls.recordingProgress(s, (i + 1) * CHUNK_MS / 1000.0);
            } catch (Exception e) { log.warn("Transcribe 송출 실패: {}", e.getMessage()); if (task != null) task.cancel(false); calls.engineNotice(s, "Amazon Transcribe 음성 전송 실패: " + SttV1Session.rootMsg(e)); close(); finish(); }
        }, 0, period, TimeUnit.MILLISECONDS);
    }

    /** 빈 AudioEvent 로 끝을 알리고, 남은 결과를 받은 뒤 서버가 닫기를 기다린다. */
    void end() {
        if (ending) return; ending = true;
        WebSocket w = ws; if (w == null) { finish(); return; }
        try { w.sendBinary(ByteBuffer.wrap(EventMessage.audio(new byte[0])), true).join(); } catch (Exception e) { close(); finish(); return; }
        closed.orTimeout(15_000, TimeUnit.MILLISECONDS).whenComplete((ok, ex) -> {
            if (ex != null) calls.engineNotice(s, "Amazon Transcribe 마지막 결과 대기 시간 초과 (15초)");
            close(); finish();
        });
    }

    void stop() { stopped = true; if (task != null) task.cancel(false); if (ws != null) end(); else finish(); }

    private void close() { try { WebSocket w = ws; if (w != null && !w.isOutputClosed()) w.sendClose(WebSocket.NORMAL_CLOSURE, ""); } catch (Exception ignored) {} }

    private synchronized void finish() {
        if (finished) return; finished = true;
        if (task != null) task.cancel(false);
        onDone.run();
    }

    double sentSeconds() { return idx * CHUNK_MS / 1000.0; }

    // ---------- SigV4 (쿼리 서명) ----------
    static URI presign(LinkSettings.Aws c, boolean stereo, ZonedDateTime now) throws Exception {
        String region = c.region(), host = "transcribestreaming." + region + ".amazonaws.com:8443", path = "/stream-transcription-websocket";
        String amzDate = now.format(DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'")), date = amzDate.substring(0, 8);
        String scope = date + "/" + region + "/transcribe/aws4_request";
        TreeMap<String, String> q = new TreeMap<>();
        q.put("language-code", c.language()); q.put("media-encoding", "pcm"); q.put("sample-rate", String.valueOf(c.sampleRate()));
        if (stereo) { q.put("enable-channel-identification", "true"); q.put("number-of-channels", "2"); }
        if (c.stability() != null && !c.stability().isBlank()) { q.put("enable-partial-results-stabilization", "true"); q.put("partial-results-stability", c.stability()); }
        if (c.vocabulary() != null && !c.vocabulary().isBlank()) q.put("vocabulary-name", c.vocabulary().trim());
        q.put("X-Amz-Algorithm", "AWS4-HMAC-SHA256"); q.put("X-Amz-Credential", c.accessKeyId() + "/" + scope); q.put("X-Amz-Date", amzDate);
        q.put("X-Amz-Expires", "300"); q.put("X-Amz-SignedHeaders", "host");
        if (c.sessionToken() != null && !c.sessionToken().isBlank()) q.put("X-Amz-Security-Token", c.sessionToken());
        String cq = canonicalQuery(q);
        String canonical = "GET\n" + path + "\n" + cq + "\nhost:" + host + "\n\nhost\n" + hex(sha256(new byte[0]));
        String toSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + hex(sha256(canonical.getBytes(StandardCharsets.UTF_8)));
        byte[] k = hmac(("AWS4" + c.secretKey()).getBytes(StandardCharsets.UTF_8), date);
        k = hmac(k, region); k = hmac(k, "transcribe"); k = hmac(k, "aws4_request");
        String sig = hex(hmac(k, toSign));
        return URI.create("wss://" + host + path + "?" + cq + "&X-Amz-Signature=" + sig);
    }

    static String canonicalQuery(SortedMap<String, String> q) {
        StringBuilder b = new StringBuilder();
        for (var e : q.entrySet()) { if (b.length() > 0) b.append('&'); b.append(enc(e.getKey())).append('=').append(enc(e.getValue())); }
        return b.toString();
    }
    /** RFC 3986 (AWS SigV4): 영숫자와 - _ . ~ 만 그대로 */
    static String enc(String v) { return URLEncoder.encode(v, StandardCharsets.UTF_8).replace("+", "%20").replace("*", "%2A").replace("%7E", "~"); }
    static byte[] sha256(byte[] b) throws Exception { return MessageDigest.getInstance("SHA-256").digest(b); }
    static byte[] hmac(byte[] key, String data) throws Exception { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); return m.doFinal(data.getBytes(StandardCharsets.UTF_8)); }
    static String hex(byte[] b) { StringBuilder s = new StringBuilder(b.length * 2); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }

    // ---------- AWS 이벤트 스트림 인코딩 ----------
    /** [전체 길이 4][헤더 길이 4][프렐류드 CRC 4][헤더…][본문…][메시지 CRC 4] (빅 엔디언, CRC32) */
    /** 연결 시험: 서명 주소로 접속 → 무음 1초(2채널 · 100ms × 10) → 끝 신호 → 닫힘까지. 결과 한 줄. */
    public static String probe(LinkSettings.Aws c, HttpClient http) throws Exception {
        if (!c.keys()) throw new IllegalStateException("AWS 키가 서버 환경 변수에 없습니다 (AWS_ACCESS_KEY_ID · AWS_SECRET_ACCESS_KEY)");
        long t0 = System.currentTimeMillis();
        var closed = new java.util.concurrent.CompletableFuture<String>();
        java.io.ByteArrayOutputStream buf = new java.io.ByteArrayOutputStream();
        int[] events = {0};
        WebSocket.Listener l = new WebSocket.Listener() {
            @Override public void onOpen(WebSocket w) { w.request(1); }
            @Override public CompletionStage<?> onBinary(WebSocket w, ByteBuffer d, boolean last) {
                byte[] x = new byte[d.remaining()]; d.get(x); buf.write(x, 0, x.length);
                if (last) {
                    EventMessage m = EventMessage.decode(buf.toByteArray()); buf.reset();
                    if ("exception".equals(m.headers.get(":message-type")))
                        closed.completeExceptionally(new IllegalStateException(m.headers.getOrDefault(":exception-type", "오류") + " · " + rootMsg(new String(m.payload, StandardCharsets.UTF_8))));
                    else events[0]++;
                }
                w.request(1); return null;
            }
            @Override public CompletionStage<?> onClose(WebSocket w, int code, String reason) { closed.complete("닫힘 " + code); return null; }
            @Override public void onError(WebSocket w, Throwable e) { closed.completeExceptionally(e); }
        };
        WebSocket ws;
        try { ws = http.newWebSocketBuilder().connectTimeout(java.time.Duration.ofSeconds(5)).buildAsync(presign(c, true, ZonedDateTime.now(java.time.ZoneOffset.UTC)), l).get(10, java.util.concurrent.TimeUnit.SECONDS); }
        catch (java.util.concurrent.ExecutionException e) { throw new IllegalStateException("접속 실패 (키·권한·리전 확인): " + SttV1Session.rootMsg(e)); }
        long open = System.currentTimeMillis() - t0;
        byte[] silent = new byte[c.sampleRate() * 2 * 2 / 10];
        for (int i = 0; i < 10; i++) ws.sendBinary(ByteBuffer.wrap(EventMessage.audio(silent)), true).get(3, java.util.concurrent.TimeUnit.SECONDS);
        ws.sendBinary(ByteBuffer.wrap(EventMessage.audio(new byte[0])), true).get(3, java.util.concurrent.TimeUnit.SECONDS);
        String d = closed.get(15, java.util.concurrent.TimeUnit.SECONDS);
        return "접속 " + open + "ms · 무음 1초(2채널 " + c.sampleRate() + "Hz) 전송 → 응답 이벤트 " + events[0] + "개 · " + d;
    }

    static String rootMsg(String body) { int i = body.indexOf("\"Message\""); if (i < 0) i = body.indexOf("\"message\""); return i < 0 ? body : body.substring(i).replaceAll("^\"[Mm]essage\"\\s*:\\s*\"", "").replaceAll("\".*$", ""); }

    static final class EventMessage {
        final Map<String, String> headers; final byte[] payload;
        EventMessage(Map<String, String> h, byte[] p) { headers = h; payload = p; }

        static byte[] audio(byte[] pcm) {
            Map<String, String> h = new LinkedHashMap<>();
            h.put(":content-type", "application/octet-stream"); h.put(":event-type", "AudioEvent"); h.put(":message-type", "event");
            return encode(h, pcm);
        }

        static byte[] encode(Map<String, String> h, byte[] payload) {
            ByteArrayOutputStream hb = new ByteArrayOutputStream();
            for (var e : h.entrySet()) {
                byte[] n = e.getKey().getBytes(StandardCharsets.UTF_8), v = e.getValue().getBytes(StandardCharsets.UTF_8);
                hb.write(n.length); hb.write(n, 0, n.length); hb.write(7); hb.write((v.length >> 8) & 0xff); hb.write(v.length & 0xff); hb.write(v, 0, v.length);
            }
            byte[] hs = hb.toByteArray(); int total = 12 + hs.length + payload.length + 4;
            ByteBuffer b = ByteBuffer.allocate(total); b.putInt(total).putInt(hs.length);
            CRC32 c = new CRC32(); c.update(b.array(), 0, 8); b.putInt((int) c.getValue());
            b.put(hs).put(payload);
            CRC32 m = new CRC32(); m.update(b.array(), 0, total - 4); b.putInt((int) m.getValue());
            return b.array();
        }

        static EventMessage decode(byte[] m) {
            ByteBuffer b = ByteBuffer.wrap(m); int total = b.getInt(), hl = b.getInt(); b.getInt();
            Map<String, String> h = new HashMap<>(); int end = 12 + hl;
            while (b.position() < end) {
                int nl = b.get() & 0xff; byte[] n = new byte[nl]; b.get(n); int type = b.get() & 0xff;
                String v;
                switch (type) {
                    case 0, 1 -> v = String.valueOf(type == 0);
                    case 2 -> v = String.valueOf(b.get());
                    case 3 -> v = String.valueOf(b.getShort());
                    case 4 -> v = String.valueOf(b.getInt());
                    case 5, 8 -> v = String.valueOf(b.getLong());
                    case 6, 7 -> { int vl = b.getShort() & 0xffff; byte[] x = new byte[vl]; b.get(x); v = type == 7 ? new String(x, StandardCharsets.UTF_8) : "(bytes)"; }
                    case 9 -> { b.position(b.position() + 16); v = "(uuid)"; }
                    default -> throw new IllegalStateException("헤더 형식 " + type);
                }
                h.put(new String(n, StandardCharsets.UTF_8), v);
            }
            byte[] p = new byte[Math.max(0, total - end - 4)]; b.position(end); b.get(p);
            return new EventMessage(h, p);
        }
    }
}
