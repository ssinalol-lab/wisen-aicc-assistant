package com.gsn.wisen.customer;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.*;

/** 데모용: cust_contact 테이블 (시연 예시 데이터 + 이 시스템에서 확정한 통화) */
@Service
public class DbCustomerHistory implements CustomerHistory {
    private final JdbcTemplate db;
    public DbCustomerHistory(JdbcTemplate db) { this.db = db; }

    private static OffsetDateTime odt(Object v) { return com.gsn.wisen.ops.NoticeController.odt(v); }

    @Override public List<Map<String, Object>> find(String custKey, String exceptCallId, int limit) {
        return db.queryForList("SELECT * FROM cust_contact WHERE cust_key = ? ORDER BY contact_at DESC, id DESC", custKey).stream()
            .filter(r -> exceptCallId == null || !exceptCallId.equals(r.get("call_id"))).limit(limit).map(r -> {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", ((Number) r.get("id")).longValue()); m.put("at", odt(r.get("contact_at"))); m.put("channel", r.get("channel"));
                m.put("type", Map.of("large", Objects.toString(r.get("type_large"), ""), "middle", Objects.toString(r.get("type_middle"), ""), "small", Objects.toString(r.get("type_small"), "")));
                m.put("inquiry", r.get("inquiry")); m.put("action", r.get("action")); m.put("result", r.get("result"));
                m.put("agentName", r.get("agent_name")); m.put("callId", r.get("call_id")); m.put("sample", r.get("sample"));
                return m;
            }).toList();
    }

    @Override public void record(String custKey, String callId, Map<String, Object> s, String agentName) {
        Map<?, ?> t = s.get("consultType") instanceof Map<?, ?> x ? x : Map.of();
        db.update("DELETE FROM cust_contact WHERE call_id = ?", callId); // 다시 확정하면 고친 내용으로
        db.update("INSERT INTO cust_contact (cust_key, contact_at, channel, type_large, type_middle, type_small, inquiry, action, result, agent_name, call_id, sample) VALUES (?,?,?,?,?,?,?,?,?,?,?,false)",
            custKey, OffsetDateTime.now(), "전화", s(t.get("large")), s(t.get("middle")), s(t.get("small")), cut(s.get("inquiry")), cut(s.get("action")), cut(s.get("result")), agentName, callId);
    }
    private static String s(Object v) { return v == null ? null : v.toString(); }
    private static String cut(Object v) { if (v == null) return null; String x = v.toString(); return x.length() > 1000 ? x.substring(0, 1000) : x; }
}
