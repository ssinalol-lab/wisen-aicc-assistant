package com.gsn.wisen.integration.stt;

import com.gsn.wisen.call.CallService;
import com.gsn.wisen.engine.Model.Line;
import com.gsn.wisen.integration.EngineProps;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.handler.AbstractWebSocketHandler;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.*;

/**
 * 내장 STT 시뮬레이터 (ws://{host}/stt-sim/stream). STT 서버가 없을 때 녹취 스트리밍 시연용.
 *
 * 실제 STT 서버와 같은 프로토콜(CALLSTART → 음성 패킷 → TEXT → CALLEND)을 받고, 음성은 인식하지 않는다.
 * 패킷의 음량으로 발화 구간을 나누고(무음 0.6초 이상이면 끝), 구간마다 그 통화에 선택된 시연 시나리오의 다음 문장을 돌려준다.
 * TX(상담사) 세션은 상담사 문장, RX(고객) 세션은 고객 문장을 쓴다. 모노(tag3 에 mono)면 대본 순서대로 쓰고 transcripts[].speaker 로 화자를 알린다 (시뮬레이터 전용 필드).
 */
@Component
public class SttSimulator extends AbstractWebSocketHandler {
    private final CallService calls; private final ObjectMapper json; private final int rate;
    private final Map<String, St> st = new java.util.concurrent.ConcurrentHashMap<>();

    public SttSimulator(CallService calls, ObjectMapper json, EngineProps props) { this.calls = calls; this.json = json; this.rate = props.stt().sampleRate(); }

    static final class St {
        String uid, dir; boolean mono; List<Line> lines = List.of(); int next, pk;
        double sec, segStart = -1, lastVoice, noise = 0; JsonNode start;
    }

    @Configuration
    @EnableWebSocket
    static class Reg implements WebSocketConfigurer {
        private final SttSimulator sim; Reg(SttSimulator sim) { this.sim = sim; }
        @Override public void registerWebSocketHandlers(WebSocketHandlerRegistry r) { r.addHandler(sim, "/stt-sim/stream").setAllowedOriginPatterns("*"); }
    }

    @Override public boolean supportsPartialMessages() { return false; }

    @Override
    protected void handleTextMessage(WebSocketSession ws, TextMessage msg) throws Exception {
        JsonNode j = json.readTree(msg.getPayload()); String type = j.path("requestType").asText();
        if ("CALLSTART".equals(type)) {
            St s = new St(); s.uid = j.path("uid").asText(); s.dir = j.path("direction").asText("RX"); s.start = j;
            s.mono = j.path("tag3").asText("").contains("mono");
            boolean ok = true;
            try {
                List<Line> all = calls.get(s.uid).script;
                s.lines = s.mono ? all : all.stream().filter(l -> ("TX".equals(s.dir) ? "a" : "c").equals(l.r())).toList();
            } catch (Exception e) { ok = false; }
            st.put(ws.getId(), s);
            Map<String, Object> m = new LinkedHashMap<>(); m.put("responseType", "CALLSTART");
            j.properties().forEach(e -> { if (!"requestType".equals(e.getKey())) m.put(e.getKey(), e.getValue()); });
            m.put("result", ok); send(ws, m);
        } else if ("CALLEND".equals(type)) {
            St s = st.get(ws.getId());
            if (s != null && s.segStart >= 0) fin(ws, s, s.lastVoice);
            send(ws, Map.of("responseType", "CALLEND", "uid", j.path("uid").asText(), "direction", j.path("direction").asText(), "result", true));
        }
    }

    @Override
    protected void handleBinaryMessage(WebSocketSession ws, BinaryMessage msg) throws Exception {
        St s = st.get(ws.getId()); if (s == null) return;
        ByteBuffer b = msg.getPayload(); byte[] all = new byte[b.remaining()]; b.get(all);
        if (all.length < 7 || !"PVO".equals(new String(all, 0, 3, StandardCharsets.US_ASCII))) return;
        int n = Integer.parseInt(new String(all, 3, 4, StandardCharsets.US_ASCII));
        int off = 7 + n, len = all.length - off; if (len <= 0) return;
        ByteBuffer p = ByteBuffer.wrap(all, off, len).order(ByteOrder.LITTLE_ENDIAN);
        double sum = 0; int cnt = len / 2; for (int i = 0; i < cnt; i++) { double v = p.getShort(); sum += v * v; }
        double rms = Math.sqrt(sum / Math.max(1, cnt)), dur = cnt / (double) rate;
        if (s.segStart < 0) s.noise = s.noise == 0 ? rms : Math.min(s.noise * 0.95 + rms * 0.05, Math.max(s.noise, rms));
        boolean voice = rms > Math.max(300, s.noise * 2.5);
        if (voice) { if (s.segStart < 0) s.segStart = s.sec; s.lastVoice = s.sec + dur; }
        s.sec += dur; s.pk++;
        if (s.segStart >= 0) {
            boolean end = (!voice && s.sec - s.lastVoice >= 0.6) || s.sec - s.segStart > 12;
            if (end) fin(ws, s, s.lastVoice);
            else if (s.pk % 2 == 0 && s.next < s.lines.size()) {
                String t = s.lines.get(s.next).t(); double est = Math.max(1.2, t.length() * 0.12);
                int k = (int) Math.min(t.length(), Math.max(1, Math.round(t.length() * (s.sec - s.segStart) / est)));
                text(ws, s, t.substring(0, k), false, s.segStart, s.sec, s.lines.get(s.next).r());
            }
        }
    }

    private void fin(WebSocketSession ws, St s, double endSec) throws Exception {
        double s0 = s.segStart; s.segStart = -1;
        if (endSec - s0 < 0.3 || s.next >= s.lines.size()) return;
        Line l = s.lines.get(s.next++);
        text(ws, s, l.t(), true, s0, endSec, l.r());
    }

    private void text(WebSocketSession ws, St s, String t, boolean end, double s0, double e0, String r) throws Exception {
        Map<String, Object> tr = new LinkedHashMap<>();
        tr.put("text", t); tr.put("endPoint", end); tr.put("startTime", Math.round(s0 * 100) / 100.0); tr.put("endTime", Math.round(e0 * 100) / 100.0);
        if (end) { String[] w = t.split(" "); List<Map<String, Object>> ws2 = new ArrayList<>(); double step = (e0 - s0) / Math.max(1, w.length);
            for (int i = 0; i < w.length; i++) ws2.add(Map.of("word", w[i], "startTime", Math.round((s0 + i * step) * 100) / 100.0, "endTime", Math.round((s0 + (i + 1) * step) * 100) / 100.0, "confidence", "0.90")); tr.put("words", ws2); }
        if (s.mono) tr.put("speaker", "a".equals(r) ? "agent" : "customer");
        send(ws, Map.of("uid", s.uid, "direction", s.dir, "responseType", "TEXT", "transcripts", List.of(tr)));
    }

    private void send(WebSocketSession ws, Object o) throws Exception { synchronized (ws) { if (ws.isOpen()) ws.sendMessage(new TextMessage(json.writeValueAsString(o))); } }

    @Override public void afterConnectionClosed(WebSocketSession ws, CloseStatus status) { st.remove(ws.getId()); }
}
