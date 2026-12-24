package com.gsn.wisen.integration.stt;

import com.gsn.wisen.integration.LinkSettings;
import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.time.ZonedDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

/** Amazon Transcribe 서명·이벤트 스트림. 기대 서명은 botocore SigV4QueryAuth 로 만든 값 (AWS 문서 예시 키, 실제 키 아님). */
class TranscribeSessionTest {
    @Test void presignMatchesBotocore() throws Exception {
        var c = new LinkSettings.Aws("transcribe", "ap-northeast-2", "ko-KR", 8000, "left", "high", "",
                "AKIDEXAMPLE", "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY", "");
        String u = TranscribeSession.presign(c, true, ZonedDateTime.parse("2026-12-24T19:18:22Z")).toString();
        assertTrue(u.startsWith("wss://transcribestreaming.ap-northeast-2.amazonaws.com:8443/stream-transcription-websocket?"));
        assertTrue(u.endsWith("X-Amz-Signature=d86e9e429b5ec5bbb25eba2bed2c245a8c0fdd59837132357ab5b5fc47e357c7"), u);
    }

    @Test void eventRoundTrip() {
        Map<String, String> h = new LinkedHashMap<>();
        h.put(":message-type", "event"); h.put(":event-type", "TranscriptEvent");
        byte[] p = "{\"Transcript\":{\"Results\":[]}}".getBytes(StandardCharsets.UTF_8);
        var m = TranscribeSession.EventMessage.decode(TranscribeSession.EventMessage.encode(h, p));
        assertEquals("TranscriptEvent", m.headers.get(":event-type"));
        assertArrayEquals(p, m.payload);
        assertEquals(16 + 0 + 88, TranscribeSession.EventMessage.audio(new byte[0]).length);
    }
}
