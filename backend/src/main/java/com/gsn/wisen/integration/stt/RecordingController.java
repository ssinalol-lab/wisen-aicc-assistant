package com.gsn.wisen.integration.stt;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.call.CallService;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.integration.EngineProps;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * IF-06 녹취 → STT 스트리밍 제어와, 엔진이 결과를 밀어 넣는 수신 경로.
 * BMT: 녹취 WAV 를 올리면 백엔드가 STT WebSocket 으로 실시간 속도로 송출하고 결과를 화면(STOMP /topic/call/{id})으로 보낸다.
 * 운영(push 방식 게이트웨이): STT 게이트웨이가 전사 결과를 /api/v1/ingest/stt/{callId}/segments 로 보낸다.
 */
@RestController
@Tag(name = "STT 연동")
public class RecordingController {
    private final SttStreamer stt; private final CallService calls; private final Accounts acc; private final EngineProps props;
    public RecordingController(SttStreamer stt, CallService calls, Accounts acc, EngineProps props) { this.stt = stt; this.calls = calls; this.acc = acc; this.props = props; }

    @Operation(summary = "녹취 파일을 STT 로 실시간 송출 시작", description = "권한: console. file(multipart, WAV: PCM 16-bit·μ-law·A-law) 또는 url(http·https 로 받을 WAV) 또는 tx·rx(화자별 분리 녹취: raw PCM s16le 8kHz 모노 또는 모노 WAV, tx = 상담사, rx = 고객) 중 하나. "
            + "스테레오는 채널별(상담사·고객) WebSocket 2개, 모노는 1개. speed 는 0.5~4배. STT 서버가 설정되지 않으면 내장 STT 시뮬레이터로 보낸다.")
    @PostMapping(value = "/api/v1/calls/{id}/recording", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, Object> upload(@PathVariable String id, @RequestParam(value = "file", required = false) MultipartFile file, @RequestParam(value = "url", required = false) String url,
                                      @RequestParam(value = "tx", required = false) MultipartFile tx, @RequestParam(value = "rx", required = false) MultipartFile rx,
                                      @RequestParam(defaultValue = "1") double speed) throws Exception {
        acc.require("console");
        if (tx != null || rx != null) { // 화자별 분리 녹취: tx = 상담사, rx = 고객 (raw PCM s16le 8kHz 모노 또는 모노 WAV)
            if (tx == null || tx.isEmpty() || rx == null || rx.isEmpty()) throw ApiException.bad("tx(상담사)와 rx(고객) 파일을 둘 다 주세요");
            try { return stt.startPair(calls.get(id), tx.getBytes(), rx.getBytes(), speed); }
            catch (IllegalArgumentException | IllegalStateException e) { throw ApiException.bad(e.getMessage()); }
        }
        byte[] wav;
        if (file != null && !file.isEmpty()) wav = file.getBytes();
        else if (url != null && !url.isBlank()) wav = download(url.trim());
        else throw ApiException.bad("녹취 파일(file) 또는 주소(url)를 주세요");
        try { return stt.start(calls.get(id), wav, speed); }
        catch (IllegalArgumentException | IllegalStateException e) { throw ApiException.bad(e.getMessage()); }
    }

    private static final long MAX = 100L * 1024 * 1024;
    private byte[] download(String url) {
        java.net.URI u;
        try { u = java.net.URI.create(url); } catch (Exception e) { throw ApiException.bad("녹취 주소가 올바르지 않습니다"); }
        if (!"http".equalsIgnoreCase(u.getScheme()) && !"https".equalsIgnoreCase(u.getScheme())) throw ApiException.bad("녹취 주소는 http 또는 https 여야 합니다");
        try {
            var c = java.net.http.HttpClient.newBuilder().version(java.net.http.HttpClient.Version.HTTP_1_1).followRedirects(java.net.http.HttpClient.Redirect.NORMAL).connectTimeout(java.time.Duration.ofSeconds(5)).build();
            var r = c.send(java.net.http.HttpRequest.newBuilder(u).timeout(java.time.Duration.ofSeconds(60)).GET().build(), java.net.http.HttpResponse.BodyHandlers.ofInputStream());
            if (r.statusCode() / 100 != 2) throw ApiException.bad("녹취를 받지 못했습니다 (HTTP " + r.statusCode() + ")");
            try (var in = r.body()) { byte[] b = in.readNBytes((int) MAX + 1); if (b.length > MAX) throw ApiException.bad("녹취 파일이 100MB 를 넘습니다"); return b; }
        } catch (ApiException e) { throw e; } catch (Exception e) { throw ApiException.bad("녹취를 받지 못했습니다: " + e.getMessage()); }
    }

    @Operation(summary = "녹취 송출 중지")
    @PostMapping("/api/v1/calls/{id}/recording:stop")
    public Map<String, Object> stop(@PathVariable String id) { stt.stop(id); return Map.of("ok", true); }

    public record IngestSegment(String speaker, String text, Boolean is_final, Long start_ms, Long end_ms, Double confidence, String sentiment) {}

    @Operation(summary = "(엔진 → WiseN) STT 전사 결과 수신", description = "push 방식 STT 게이트웨이용. 헤더 X-Engine-Token. is_final=false 는 화면 자막만 갱신.")
    @PostMapping("/api/v1/ingest/stt/{callId}/segments")
    public Map<String, Object> ingest(@PathVariable String callId, @RequestHeader(value = "X-Engine-Token", required = false) String token, @RequestBody IngestSegment in) {
        String want = props.ingest().token();
        if (want != null && !want.isBlank() && !want.equals(token)) throw ApiException.forbidden();
        if (in.text() == null || in.text().isBlank()) throw ApiException.bad("text 가 비었습니다");
        var s = calls.get(callId); String r = "agent".equals(in.speaker()) || "a".equals(in.speaker()) ? "a" : "c";
        if (Boolean.FALSE.equals(in.is_final())) { calls.partial(s, r, in.text()); return Map.of("ok", true, "final", false); }
        Map<String, Object> extra = new LinkedHashMap<>();
        if (in.start_ms() != null || in.end_ms() != null) extra.put("audioMs", Map.of("start", in.start_ms() == null ? -1 : in.start_ms(), "end", in.end_ms() == null ? -1 : in.end_ms()));
        if (in.confidence() != null) extra.put("confidence", in.confidence());
        if (in.sentiment() != null) extra.put("sttSentiment", in.sentiment());
        calls.segment(s, new Line(r, in.text().trim()), "WiseN STT", extra);
        return Map.of("ok", true, "final", true);
    }
}
