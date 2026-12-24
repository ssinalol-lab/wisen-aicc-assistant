package com.gsn.wisen.integration;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;

/**
 * 엔진 연동 설정 (통합 어드민 > 시스템 > 엔진 연동 설정). DB(engine_link)에 키·값으로 두고, 저장하면 바로 적용한다.
 * 대상: POC 연동 서버 = 상담 분석 API v1 (현대이지웰 POC, 명세서 0.0.1).
 * <pre>
 *  GET  /health          서버 생존 (인증 없음)
 *  GET  /v1/types        상담유형 135개 (대·중·소, CT 코드)
 *  POST /v1/classify     발화문 → 상담유형 후보 (matched·score)
 *  POST /v1/summarize    대화 → 고객·상담사·전체 요약
 *  WS   /v1/stt          스테레오 PCM16 스트림 → 발화별 final, end 뒤 done
 * </pre>
 * 인증은 모든 /v1/* 에 X-API-Key (서버용 키). 키는 백엔드에만 두고 화면에는 끝 4자리만 보인다.
 * 처음 값은 환경 변수(WISEN_POC_BASE_URL·WISEN_POC_API_KEY)에서 오고, 화면에서 저장하면 DB 값이 우선한다.
 */
@Component
public class LinkSettings {
    private static final Logger log = LoggerFactory.getLogger(LinkSettings.class);
    public static final String DEFAULT_URL = "https://hyundai-ezwell-poc.wisenstt.com";

    /**
     * stt: 녹취 실시간 STT 를 WS /v1/stt 로, classify: 고객 발화 분류를 /v1/classify 로, summarize: 통화 종료 요약을 /v1/summarize 로.
     * sampleRate: STT 로 보내는 샘플레이트 (8000 = 콜센터 녹취 그대로, 16000 = 서버 기본), customerChannel: 고객 채널 left|right.
     */
    public record Poc(String baseUrl, String apiKey, boolean stt, boolean classify, boolean summarize, int sampleRate, String customerChannel,
                      int topK, int classifyMs, int summarizeMs, String updatedAt, String updatedBy) {
        public boolean ready() { return baseUrl != null && !baseUrl.isBlank() && apiKey != null && !apiKey.isBlank(); }
        public boolean sttOn() { return stt && ready(); }
        public boolean classifyOn() { return classify && ready(); }
        public boolean summarizeOn() { return summarize && ready(); }
        public String base() { String b = baseUrl == null ? "" : baseUrl.trim(); while (b.endsWith("/")) b = b.substring(0, b.length() - 1); return b; }
        /** https://host → wss://host/v1/stt */
        public String wsUrl() { String b = base(); return (b.startsWith("https://") ? "wss://" + b.substring(8) : b.startsWith("http://") ? "ws://" + b.substring(7) : b) + "/v1/stt"; }
        public String keyHint() { return apiKey == null || apiKey.isBlank() ? "" : "••••" + apiKey.substring(Math.max(0, apiKey.length() - 4)); }
        public Poc withKey(String url, String key) { return new Poc(url, key, stt, classify, summarize, sampleRate, customerChannel, topK, classifyMs, summarizeMs, updatedAt, updatedBy); }
    }

    /**
     * AI QA 채점 서버(AutoQA, 자체 LLM 채점 API v1.0.0: POST /qa/score · GET /health, 인증 없음·사내망).
     * 켜면 통화 종료 후 규칙 채점 다음에 /qa/score 로 보내고, 결과가 오면 AI QA 를 그 점수로 바꾼다. 환경 변수 WISEN_AI_QA_BASE_URL 보다 우선.
     */
    public record Qa(String baseUrl, boolean enabled, int timeoutMs) {
        public String base() { String b = baseUrl == null ? "" : baseUrl.trim(); while (b.endsWith("/")) b = b.substring(0, b.length() - 1); return b; }
        public boolean on() { return enabled && !base().isEmpty(); }
    }

    /**
     * 실시간 STT 엔진 선택: provider = wisen(WiseN STT 서버, 기본) | transcribe(Amazon Transcribe 스트리밍).
     * Transcribe 키는 환경 변수(AWS_ACCESS_KEY_ID · AWS_SECRET_ACCESS_KEY · AWS_SESSION_TOKEN)에서만 읽고 DB·화면에는 남기지 않는다.
     */
    public record Aws(String provider, String region, String language, int sampleRate, String customerChannel, String stability, String vocabulary,
                      String accessKeyId, String secretKey, String sessionToken) {
        public boolean keys() { return accessKeyId != null && !accessKeyId.isBlank() && secretKey != null && !secretKey.isBlank(); }
        public boolean on() { return "transcribe".equals(provider) && keys(); }
        public String keyHint() { return accessKeyId == null || accessKeyId.length() < 4 ? "" : "••••" + accessKeyId.substring(accessKeyId.length() - 4); }
    }

    /** 화면 입력. apiKey 가 null 이면 기존 키 유지, "" 이면 지운다. qa* 는 AI QA 채점 서버(AutoQA). */
    public record Input(String baseUrl, String apiKey, Boolean stt, Boolean classify, Boolean summarize, Integer sampleRate, String customerChannel,
                        Integer topK, Integer classifyMs, Integer summarizeMs, String qaBaseUrl, Boolean qa, Integer qaMs,
                        String sttProvider, String awsRegion, Integer awsSampleRate, String awsCustomerChannel, String awsStability, String awsVocabulary) {}

    private static final Set<Integer> RATES = Set.of(8000, 16000, 24000, 32000, 44100, 48000);
    private final JdbcTemplate jdbc; private final String envUrl, envKey, awsId, awsSecret, awsToken, awsRegionEnv;
    private volatile Poc cur; private volatile Qa qcur; private volatile Aws acur; private final List<Consumer<Poc>> listeners = new CopyOnWriteArrayList<>();

    public LinkSettings(JdbcTemplate jdbc, @Value("${wisen.poc.base-url:" + DEFAULT_URL + "}") String envUrl, @Value("${wisen.poc.api-key:}") String envKey,
                        @Value("${AWS_ACCESS_KEY_ID:}") String awsId, @Value("${AWS_SECRET_ACCESS_KEY:}") String awsSecret, @Value("${AWS_SESSION_TOKEN:}") String awsToken,
                        @Value("${AWS_REGION:ap-northeast-2}") String awsRegion) {
        this.awsId = awsId == null ? "" : awsId.trim(); this.awsSecret = awsSecret == null ? "" : awsSecret.trim(); this.awsToken = awsToken == null ? "" : awsToken.trim();
        this.awsRegionEnv = awsRegion == null || awsRegion.isBlank() ? "ap-northeast-2" : awsRegion.trim();
        this.jdbc = jdbc; this.envUrl = envUrl == null || envUrl.isBlank() ? DEFAULT_URL : envUrl; this.envKey = envKey == null ? "" : envKey;
    }

    public Poc poc() { Poc p = cur; if (p == null) { p = load(); cur = p; } return p; }
    public Aws aws() { Aws a = acur; if (a == null) { poc(); a = acur; } return a; }
    public Qa qa() { Qa q = qcur; if (q == null) { poc(); q = qcur; } return q == null ? new Qa("", false, 30000) : q; }

    /** 설정이 바뀌면 부른다 (엔진 클라이언트 재생성). */
    public void onChange(Consumer<Poc> l) { listeners.add(l); }

    private Poc load() {
        Map<String, String> m = new HashMap<>(); String at = null, by = null;
        try {
            for (var r : jdbc.queryForList("SELECT k, v, updated_at, updated_by FROM engine_link")) {
                m.put((String) r.get("k"), (String) r.get("v"));
                Object t = r.get("updated_at"); String ts = t == null ? null : t.toString();
                if (ts != null && (at == null || ts.compareTo(at) > 0)) { at = ts; by = (String) r.get("updated_by"); }
            }
        } catch (Exception e) { log.warn("engine_link 읽기 실패 (기본값 사용): {}", e.getMessage()); }
        qcur = new Qa(m.getOrDefault("qa.base_url", ""), bool(m.get("qa.enabled")), num(m.get("qa.timeout_ms"), 30000));
        acur = new Aws("transcribe".equals(m.get("stt.provider")) ? "transcribe" : "wisen", m.getOrDefault("aws.region", awsRegionEnv), "ko-KR",
                num(m.get("aws.sample_rate"), 8000), "right".equals(m.get("aws.customer_channel")) ? "right" : "left",
                m.getOrDefault("aws.stability", "high"), m.getOrDefault("aws.vocabulary", ""), awsId, awsSecret, awsToken);
        return new Poc(m.getOrDefault("poc.base_url", envUrl), m.getOrDefault("poc.api_key", envKey),
                bool(m.get("poc.stt")), bool(m.get("poc.classify")), bool(m.get("poc.summarize")),
                num(m.get("poc.sample_rate"), 8000), "right".equals(m.get("poc.customer_channel")) ? "right" : "left",
                num(m.get("poc.top_k"), 5), num(m.get("poc.classify_ms"), 3000), num(m.get("poc.summarize_ms"), 20000), at == null ? null : at.substring(0, Math.min(19, at.length())), by);
    }

    private static boolean bool(String v) { return "true".equals(v); }
    private static int num(String v, int d) { try { return v == null ? d : Integer.parseInt(v.trim()); } catch (NumberFormatException e) { return d; } }

    /** 검증 → 저장 → 적용. 바뀐 항목 이름을 돌려준다 (감사 로그용, 키 값은 남기지 않는다). */
    public synchronized List<String> save(Input in, String actor) {
        Poc o = poc(); List<String> changed = new ArrayList<>();
        Map<String, String> v = new LinkedHashMap<>();
        if (in.baseUrl() != null) {
            String u = in.baseUrl().trim();
            if (!u.isEmpty() && !u.matches("(?i)^https?://[^\\s/]+(:\\d+)?(/[^\\s]*)?$")) throw new IllegalArgumentException("서버 주소는 https://호스트 형식이어야 합니다");
            v.put("poc.base_url", u);
        }
        if (in.apiKey() != null) { String k = in.apiKey().trim(); if (k.length() > 500) throw new IllegalArgumentException("API Key 가 너무 깁니다"); v.put("poc.api_key", k); }
        if (in.stt() != null) v.put("poc.stt", in.stt().toString());
        if (in.classify() != null) v.put("poc.classify", in.classify().toString());
        if (in.summarize() != null) v.put("poc.summarize", in.summarize().toString());
        if (in.sampleRate() != null) { if (!RATES.contains(in.sampleRate())) throw new IllegalArgumentException("샘플레이트는 " + new TreeSet<>(RATES) + " 중 하나여야 합니다"); v.put("poc.sample_rate", in.sampleRate().toString()); }
        if (in.customerChannel() != null) { if (!Set.of("left", "right").contains(in.customerChannel())) throw new IllegalArgumentException("고객 채널은 left 또는 right"); v.put("poc.customer_channel", in.customerChannel()); }
        if (in.topK() != null) v.put("poc.top_k", String.valueOf(Math.max(2, Math.min(20, in.topK()))));
        if (in.classifyMs() != null) v.put("poc.classify_ms", String.valueOf(Math.max(500, Math.min(10_000, in.classifyMs()))));
        if (in.summarizeMs() != null) v.put("poc.summarize_ms", String.valueOf(Math.max(3000, Math.min(120_000, in.summarizeMs()))));
        if (in.qaBaseUrl() != null) {
            String u = in.qaBaseUrl().trim();
            if (!u.isEmpty() && !u.matches("(?i)^https?://[^\\s/]+(:\\d+)?(/[^\\s]*)?$")) throw new IllegalArgumentException("AutoQA 주소는 http(s)://호스트:포트 형식이어야 합니다");
            v.put("qa.base_url", u);
        }
        if (in.qa() != null) v.put("qa.enabled", in.qa().toString());
        if (in.qaMs() != null) v.put("qa.timeout_ms", String.valueOf(Math.max(5000, Math.min(120_000, in.qaMs()))));
        if (in.sttProvider() != null) { if (!Set.of("wisen", "transcribe").contains(in.sttProvider())) throw new IllegalArgumentException("STT 엔진은 wisen 또는 transcribe"); v.put("stt.provider", in.sttProvider()); }
        if (in.awsRegion() != null) { String r = in.awsRegion().trim(); if (!r.matches("^[a-z]{2}(-[a-z]+)+-\\d$")) throw new IllegalArgumentException("리전 형식이 아닙니다 (예: ap-northeast-2)"); v.put("aws.region", r); }
        if (in.awsSampleRate() != null) { if (!Set.of(8000, 16000).contains(in.awsSampleRate())) throw new IllegalArgumentException("Transcribe 샘플레이트는 8000 또는 16000"); v.put("aws.sample_rate", in.awsSampleRate().toString()); }
        if (in.awsCustomerChannel() != null) { if (!Set.of("left", "right").contains(in.awsCustomerChannel())) throw new IllegalArgumentException("고객 채널은 left 또는 right"); v.put("aws.customer_channel", in.awsCustomerChannel()); }
        if (in.awsStability() != null) { if (!Set.of("", "low", "medium", "high").contains(in.awsStability())) throw new IllegalArgumentException("부분 결과 안정화는 low·medium·high 또는 끔"); v.put("aws.stability", in.awsStability()); }
        if (in.awsVocabulary() != null) { String w = in.awsVocabulary().trim(); if (!w.isEmpty() && !w.matches("^[0-9a-zA-Z._-]{1,200}$")) throw new IllegalArgumentException("사용자 지정 어휘 이름 형식이 아닙니다"); v.put("aws.vocabulary", w); }
        Map<String, String> before = current(o);
        Timestamp now = Timestamp.from(Instant.now());
        for (var e : v.entrySet()) {
            if (Objects.equals(before.get(e.getKey()), e.getValue())) continue;
            changed.add(e.getKey().equals("poc.api_key") ? (e.getValue().isEmpty() ? "API Key 삭제" : "API Key 변경") : e.getKey().startsWith("qa.") ? "autoqa." + e.getKey().substring(3) + "=" + e.getValue() : (e.getKey().startsWith("stt.") || e.getKey().startsWith("aws.")) ? e.getKey() + "=" + e.getValue() : e.getKey().substring(4) + "=" + e.getValue());
            int n = jdbc.update("UPDATE engine_link SET v = ?, updated_at = ?, updated_by = ? WHERE k = ?", e.getValue(), now, actor, e.getKey());
            if (n == 0) jdbc.update("INSERT INTO engine_link (k, v, updated_at, updated_by) VALUES (?, ?, ?, ?)", e.getKey(), e.getValue(), now, actor);
        }
        cur = load();
        if (!changed.isEmpty()) for (var l : listeners) try { l.accept(cur); } catch (Exception e) { log.warn("연동 설정 적용 실패: {}", e.getMessage()); }
        return changed;
    }

    private Map<String, String> current(Poc p) {
        Map<String, String> m = new HashMap<>();
        m.put("poc.base_url", p.baseUrl()); m.put("poc.api_key", p.apiKey()); m.put("poc.stt", String.valueOf(p.stt())); m.put("poc.classify", String.valueOf(p.classify()));
        m.put("poc.summarize", String.valueOf(p.summarize())); m.put("poc.sample_rate", String.valueOf(p.sampleRate())); m.put("poc.customer_channel", p.customerChannel());
        m.put("poc.top_k", String.valueOf(p.topK())); m.put("poc.classify_ms", String.valueOf(p.classifyMs())); m.put("poc.summarize_ms", String.valueOf(p.summarizeMs()));
        Aws a = acur; if (a != null) { m.put("stt.provider", a.provider()); m.put("aws.region", a.region()); m.put("aws.sample_rate", String.valueOf(a.sampleRate())); m.put("aws.customer_channel", a.customerChannel()); m.put("aws.stability", a.stability()); m.put("aws.vocabulary", a.vocabulary()); }
        Qa q = qcur; if (q != null) { m.put("qa.base_url", q.baseUrl()); m.put("qa.enabled", String.valueOf(q.enabled())); m.put("qa.timeout_ms", String.valueOf(q.timeoutMs())); }
        return m;
    }

    /** 화면용 (키는 끝 4자리만). */
    public Map<String, Object> view() {
        Poc p = poc(); Map<String, Object> m = new LinkedHashMap<>();
        m.put("baseUrl", p.baseUrl()); m.put("wsUrl", p.wsUrl()); m.put("keySet", p.apiKey() != null && !p.apiKey().isBlank()); m.put("keyHint", p.keyHint());
        m.put("stt", p.stt()); m.put("classify", p.classify()); m.put("summarize", p.summarize());
        m.put("sampleRate", p.sampleRate()); m.put("customerChannel", p.customerChannel()); m.put("topK", p.topK());
        m.put("classifyMs", p.classifyMs()); m.put("summarizeMs", p.summarizeMs());
        m.put("active", Map.of("stt", p.sttOn(), "classify", p.classifyOn(), "summarize", p.summarizeOn()));
        Qa q = qa(); m.put("qa", Map.of("baseUrl", q.baseUrl(), "enabled", q.enabled(), "timeoutMs", q.timeoutMs(), "active", q.on()));
        Aws a = aws(); Map<String, Object> am = new LinkedHashMap<>();
        am.put("provider", a.provider()); am.put("region", a.region()); am.put("language", a.language()); am.put("sampleRate", a.sampleRate());
        am.put("customerChannel", a.customerChannel()); am.put("stability", a.stability()); am.put("vocabulary", a.vocabulary());
        am.put("keySet", a.keys()); am.put("keyHint", a.keyHint()); am.put("sessionToken", a.sessionToken() != null && !a.sessionToken().isBlank()); am.put("active", a.on());
        m.put("transcribe", am);
        m.put("updatedAt", p.updatedAt()); m.put("updatedBy", p.updatedBy());
        return m;
    }
}
