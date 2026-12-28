package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.Contact;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.HexFormat;
import java.util.Optional;
import java.util.Set;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import tools.jackson.databind.JsonNode;

/**
 * Amazon Connect 상담 기록(CTR) JSON → 통계용 상담 기록.
 * 필드 이름은 AWS 문서 "Data model for contact records" 기준. 아웃바운드 실패 사유는 시험 통화로 한 번 더 확인할 것.
 */
final class CtrParser {
    private final CcProps.Connect cfg;
    CtrParser(CcProps.Connect cfg) { this.cfg = cfg; }

    /** 전화가 아니거나 아직 끝나지 않은 기록은 비운다 */
    Optional<Contact> parse(JsonNode n) {
        if (!"VOICE".equals(text(n, "/Channel")) || text(n, "/ContactId") == null) return Optional.empty();
        LocalDateTime init = time(n, "/InitiationTimestamp"), end = time(n, "/DisconnectTimestamp"); if (init == null || end == null) return Optional.empty();
        String im = Optional.ofNullable(text(n, "/InitiationMethod")).orElse("INBOUND"), reason = Optional.ofNullable(text(n, "/DisconnectReason")).orElse("");
        if (Set.of("MONITOR", "DISCONNECT", "FLOW", "AGENT_REPLY", "CAMPAIGN_PREVIEW").contains(im)) return Optional.empty();   // 고객 통화가 아닌 기록
        String method = switch (im) { case "OUTBOUND", "EXTERNAL_OUTBOUND" -> "OUTBOUND"; case "CALLBACK" -> "CALLBACK"; case "TRANSFER", "QUEUE_TRANSFER" -> "TRANSFER"; default -> "INBOUND"; };
        LocalDateTime enq = time(n, "/Queue/EnqueueTimestamp"), conn = time(n, "/Agent/ConnectedToAgentTimestamp"), sys = time(n, "/ConnectedToSystemTimestamp");
        int hold = num(n, "/Agent/CustomerHoldDuration"), acw = num(n, "/Agent/AfterContactWorkDuration"), talk = num(n, "/Agent/AgentInteractionDuration");
        String stage = text(n, "/Attributes/" + cfg.attrIvrStage()), outcome;
        if (method.equals("INBOUND")) outcome = conn != null ? "ANSWERED" : enq != null ? "QUEUE_ABANDON" : "완료".equals(stage) || "자체 완결".equals(stage) || reason.equals("CONTACT_FLOW_DISCONNECT") ? "SELF" : "IVR_ABANDON";
        else outcome = switch (reason) { case "TELECOM_BUSY" -> "BUSY"; case "TELECOM_NUMBER_INVALID" -> "INVALID"; case "TELECOM_UNANSWERED", "TELECOM_TIMEOUT" -> "NO_ANSWER"; case "TELECOM_POTENTIAL_BLOCKING", "TELECOM_ORIGINATOR_CANCEL" -> "REJECTED";
            default -> talk > 0 ? "CONNECTED" : "NO_ANSWER"; };
        if (enq != null && conn == null && method.equals("INBOUND")) stage = "상담사 연결 대기"; else if (enq != null) stage = method.equals("INBOUND") ? "상담사 연결 대기" : null;
        int queue = enq == null ? 0 : sec(enq, conn != null ? conn : Optional.ofNullable(time(n, "/Queue/DequeueTimestamp")).orElse(end));
        String phone = text(n, "/CustomerEndpoint/Address"), dnis = Optional.ofNullable(text(n, "/Attributes/" + cfg.attrDnis())).orElse(text(n, "/SystemEndpoint/Address"));
        // 고객 쪽 점수는 앱·웹 통화에만 있다. 일반 전화(PSTN)는 상담사 쪽 점수뿐이다 (AWS 문서)
        Double qa = dbl(n, "/QualityMetrics/Agent/Audio/QualityScore"), qc = dbl(n, "/QualityMetrics/Customer/Audio/QualityScore"); Double quality = qa == null ? qc : qc == null ? qa : Double.valueOf(Math.min(qa, qc));
        JsonNode issues = n.at("/QualityMetrics/Agent/Audio/PotentialQualityIssues"); String issue = issues.isArray() && !issues.isEmpty() ? issues.get(0).asString() : null;
        LocalDateTime updated = time(n, "/LastUpdateTimestamp");
        return Optional.of(new Contact(text(n, "/ContactId"), init, method, outcome, dnis, stage, id(text(n, "/Queue/ARN")), id(text(n, "/Agent/ARN")), text(n, "/Attributes/" + cfg.attrCtype()),
            hash(phone), mask(phone), method.equals("INBOUND") && sys != null ? sec(sys, enq != null ? enq : end) : 0, queue, talk, hold, acw, time(n, "/TransferCompletedTimestamp") != null || conn != null && text(n, "/NextContactId") != null, "true".equals(text(n, "/Attributes/callbackRequested")),
            quality, issue, false, false, false, reason.isEmpty() ? null : reason.length() > 40 ? reason.substring(0, 40) : reason, updated != null ? updated : end, Model.Extra.NONE));
    }
    static String id(String arn) { return arn == null ? null : arn.substring(arn.lastIndexOf('/') + 1); }
    static LocalDateTime kst(Instant i) { return i == null ? null : LocalDateTime.ofInstant(i, SimSource.KST).withNano(0); }
    private static int sec(LocalDateTime a, LocalDateTime b) { return (int) Math.max(0, Duration.between(a, b).toSeconds()); }
    private static String text(JsonNode n, String p) { JsonNode v = n.at(p); return v.isMissingNode() || v.isNull() || v.asString().isBlank() ? null : v.asString(); }
    private static int num(JsonNode n, String p) { return n.at(p).asInt(0); }
    private static Double dbl(JsonNode n, String p) { JsonNode v = n.at(p); return v.isNumber() ? Double.valueOf(v.asDouble()) : null; }
    private static LocalDateTime time(JsonNode n, String p) { String s = text(n, p); return s == null ? null : kst(Instant.parse(s)); }
    static String mask(String p) { return p == null || p.length() < 7 ? null : p.replaceFirst("^\\+82", "0").replaceFirst("^(\\d{2,3})\\d{3,4}(\\d{4})$", "$1-****-$2"); }
    /** 번호 원문은 저장하지 않는다. 비밀 값이 없으면 재인입을 계산하지 않는다 */
    private String hash(String p) {
        if (p == null || cfg.customerSalt() == null || cfg.customerSalt().isBlank()) return null;
        try { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(cfg.customerSalt().getBytes(StandardCharsets.UTF_8), "HmacSHA256")); return HexFormat.of().formatHex(m.doFinal(p.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
}
