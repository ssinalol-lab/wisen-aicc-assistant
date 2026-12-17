package com.gsn.wisen.integration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 외부 엔진 연동 설정 (wisen.engine.*). 각 엔진은 mode 하나로 규칙·내장 엔진과 실제 엔진을 바꾼다.
 * 실제 엔진이 실패하거나 차단기(circuit breaker)가 열리면 호출부는 규칙·내장 엔진으로 대체한다.
 */
@ConfigurationProperties("wisen.engine")
public record EngineProps(Stt stt, Ai ai, Ingest ingest) {
    public EngineProps {
        stt = stt == null ? new Stt("script", "", "", "", 8000, 3200, 1, "IN", "", 3000, 10_000) : stt;
        ai = ai == null ? new Ai("local", "", "", 1500, 1500, 3000, 5000, 30_000, 3000, 10_000, "") : ai;
        ingest = ingest == null ? new Ingest("") : ingest;
    }

    /**
     * WiseN AI 엔진 서버 (BMT Mock API 명세서 1차안: /ta/analyze, /assist/recommend, /assist/answer, /summary/consult, /qa/score(WiseN 추가), /kms/search, /kms/{n}, /kms/index, /health).
     * 엔진 서버 안에서 vLLM(sLLM)·임베딩·벡터 검색·오케스트레이션을 쓰고, WiseN 백엔드는 이 계약만 안다.
     * mode: local(백엔드 내장 규칙 엔진, 같은 계약을 /engine-api 로도 노출) | remote(baseUrl 의 엔진 서버 호출, 실패하면 내장 엔진으로 대체).
     * 시간 제한은 엔드포인트별(ms): ta, recommend, answer, summary, qa(채점, 통화 종료 뒤 비동기), search, index.
     */
    public record Ai(String mode, String baseUrl, String apiKey, int taMs, int recommendMs, int answerMs, int summaryMs, int qaMs, int searchMs, int indexMs, String qaBaseUrl) {
        public boolean remote() { return "remote".equals(mode) && baseUrl != null && !baseUrl.isBlank(); }
        /** AI QA 채점 서버(AutoQA)를 따로 둘 때의 주소. 비어 있으면 remote 일 때 baseUrl 을 쓴다. */
        public boolean qaSeparate() { return qaBaseUrl != null && !qaBaseUrl.isBlank(); }
        public String qaUrl() { return qaSeparate() ? qaBaseUrl : remote() ? baseUrl : ""; }
    }

    /**
     * IF-06~08 WiseN STT. mode: script(시연 대본) | wisen(녹취를 WebSocket 으로 실시간 송출해 전사 수신).
     * 규격: STT 서버 WebSocket 가이드 v2.0.3 (CALLSTART → 음성 패킷 반복 → CALLEND, 상담사 TX·고객 RX 세션 분리, PCM 16-bit mono).
     * wsUrl 스트리밍 주소(wss://host:port/경로), sampleRate 서버 설정 샘플레이트(기본 8000), payloadBytes 패킷당 PCM 바이트(기본 3200 = 8kHz 200ms, 세션 내 고정),
     * agentChannel 스테레오 녹취에서 상담사 채널(Amazon Connect 녹취는 0=고객, 1=상담사), conId IN/OUT, division 센터명,
     * controlTimeoutMs CALLSTART 응답 대기, finalTimeoutMs CALLEND 응답(미처리 결과 수신 완료) 대기, httpUrl 사전 배포·재전사 REST(별도 규격).
     */
    public record Stt(String mode, String wsUrl, String httpUrl, String apiKey, int sampleRate, int payloadBytes, int agentChannel,
                      String conId, String division, int controlTimeoutMs, int finalTimeoutMs) {
        public boolean on() { return "wisen".equals(mode) && wsUrl != null && !wsUrl.isBlank(); }
        /** 패킷 하나의 오디오 길이(ms). */
        public int chunkMs() { return Math.max(10, payloadBytes / 2 * 1000 / Math.max(1, sampleRate)); }
    }

    /** 엔진 → WiseN 수신(STT 전사 등) 인증 토큰. 비우면 검사하지 않는다 (PC 데모). */
    public record Ingest(String token) {}
}
