package com.gsn.wisen.customer;

import java.util.List;
import java.util.Map;

/** 고객 이전 상담 이력 조회. 데모는 DB(cust_contact) 구현, 운영은 고객사 CRM·상담 이력 API 구현으로 바꾼다 */
public interface CustomerHistory {
    /** custKey = 본인확인 정보(이름|생년월일)의 SHA-256 (원문은 저장하지 않음). 운영은 고객사 고객 ID를 쓰거나, 이 방식을 쓸 때는 비밀값을 넣은 HMAC 으로 바꾼다(경우의 수 대입 방지). 최근 순 */
    List<Map<String, Object>> find(String custKey, String exceptCallId, int limit);
    /** 이 시스템에서 확정한 통화를 이력에 남긴다 */
    void record(String custKey, String callId, Map<String, Object> summary, String agentName);

    static String key(String name, String birth6) {
        try {
            var d = java.security.MessageDigest.getInstance("SHA-256").digest((name + "|" + birth6).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return java.util.HexFormat.of().formatHex(d);
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
}
