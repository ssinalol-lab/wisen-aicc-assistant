package com.gsn.wisen.ops;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.Audit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 위험 상담 알림. 고객 확정 발화(마스킹·인식 의심 거르기 뒤)를 감지 단어 사전과 맞춰 보고, 고객 부정 감정이 정한 횟수(기본 3번) 이어지면 '심한 불만'으로 알린다.
 * 민원 위험도 점수(RiskScore)가 정한 단계에 오르면 한 번 더 알린다.
 * 같은 통화·같은 이유는 2분 안이면 한 건으로 묶는다 (hits 증가). 상담사 [팀장 호출]은 따로 한 건.
 */
@Service
public class RiskService {
    private final JdbcTemplate db; private final Accounts acc; private final Audit audit;
    private volatile List<Map<String, Object>> rules = List.of();
    public RiskService(JdbcTemplate db, Accounts acc, Audit audit) { this.db = db; this.acc = acc; this.audit = audit; }

    private volatile RiskScore.Setting setting;
    public synchronized void reload() {
        rules = db.queryForList("SELECT * FROM risk_rule ORDER BY sort_no, id");
        var r = db.queryForMap("SELECT * FROM risk_setting WHERE id = 1");
        setting = new RiskScore.Setting(n(r, "neg_point"), n(r, "neg_cap"), n(r, "streak_n"), n(r, "streak_point"), n(r, "repeat_point"), n(r, "warn_at"), n(r, "high_at"), String.valueOf(r.get("alert_level")));
    }
    private static int n(Map<String, Object> r, String k) { return ((Number) r.get(k)).intValue(); }
    public RiskScore.Setting setting() { if (setting == null) reload(); return setting; }

    /** 관리자 설정 저장. 다음 고객 발화부터 바로 적용한다. */
    public void saveSetting(RiskScore.Setting x, String actor) {
        db.update("UPDATE risk_setting SET neg_point=?, neg_cap=?, streak_n=?, streak_point=?, repeat_point=?, warn_at=?, high_at=?, alert_level=?, updated_at=?, updated_by=? WHERE id = 1",
                x.negPoint(), x.negCap(), x.streakN(), x.streakPoint(), x.repeatPoint(), x.warnAt(), x.highAt(), x.alertLevel(), OffsetDateTime.now(), actor);
        reload(); audit.log(actor, "risk", "민원 위험도 설정 저장: 주의 " + x.warnAt() + " · 위험 " + x.highAt());
    }

    /** 통화 한 건의 민원 위험도 (고객 발화만 넣는다) */
    public RiskScore.Result score(List<RiskScore.Utt> customer) {
        List<RiskScore.Rule> rs = rules().stream().filter(r -> Boolean.TRUE.equals(r.get("active")))
                .map(r -> new RiskScore.Rule(String.valueOf(r.get("name")), String.valueOf(r.get("keywords")), String.valueOf(r.get("excludes") == null ? "" : r.get("excludes")), n(r, "weight"))).toList();
        return RiskScore.compute(customer, rs, setting());
    }

    /** 위험도 단계가 올랐을 때 (설정한 단계 이상이면) 팀장에게 알린다 */
    public void onLevel(String callId, String agentId, String agentName, RiskScore.Result r, String text) {
        try {
            String at = setting().alertLevel();
            if ("off".equals(at) || RiskScore.rank(r.level()) < RiskScore.rank(at)) return;
            raise(callId, agentId, agentName, "auto", "민원 위험도 " + ("high".equals(r.level()) ? "위험" : "주의") + " · " + r.score() + "점", "민원 위험도", text, r.reasons().isEmpty() ? null : r.reasons().get(0).segIdx());
        } catch (Exception e) { /* 알림 실패가 상담을 막지 않게 */ }
    }
    public List<Map<String, Object>> rules() { if (rules.isEmpty()) reload(); return rules; }

    /** 고객 확정 발화 1건 (CallService 가 부른다). recentSents = 최근 고객 발화 감정 (새것이 끝) */
    public void onCustomer(String callId, String agentId, String agentName, String text, int idx, List<String> recentSents) {
        try {
            for (var r : rules()) {
                if (!Boolean.TRUE.equals(r.get("active"))) continue;
                String w = hit(text, String.valueOf(r.get("keywords")), String.valueOf(r.get("excludes") == null ? "" : r.get("excludes")));
                if (w != null) raise(callId, agentId, agentName, "auto", r.get("name") + " 감지 · '" + w + "'", String.valueOf(r.get("name")), text, idx);
            }
            int n = recentSents.size(), k = setting().streakN();
            if (n >= k && recentSents.subList(n - k, n).stream().allMatch("neg"::equals)) raise(callId, agentId, agentName, "auto", "심한 불만 · 부정 감정 " + k + "회 연속", "심한 불만", text, idx);
        } catch (Exception e) { /* 알림 실패가 상담을 막지 않게 */ }
    }

    /** 감지 단어 찾기. 제외 표현(예: '업데이트' 안의 '데이트', '고소한')을 먼저 지운 뒤, 띄어쓰기 차이는 무시하고 맞춘다 */
    public static String hit(String text, String keywords, String excludes) {
        if (text == null || text.isBlank()) return null;
        String t = text;
        for (String x : excludes.split("\\|")) { String e = x.trim(); if (!e.isEmpty()) t = t.replace(e, " "); }
        String flat = t.replaceAll("\\s+", "");
        for (String k : keywords.split("\\|")) { String w = k.trim(); if (!w.isEmpty() && (t.contains(w) || flat.contains(w.replaceAll("\\s+", "")))) return w; }
        return null;
    }

    /** 알림 한 건. key(이유 분류)가 같고 2분 안이며 아직 아무도 확인하지 않았으면 묶는다 (확인한 뒤 다시 나오면 새 알림) */
    public synchronized Map<String, Object> raise(String callId, String agentId, String agentName, String kind, String reason, String key, String text, Integer idx) {
        var now = OffsetDateTime.now();
        if ("auto".equals(kind)) {
            var old = db.queryForList("SELECT id, last_at FROM risk_alert WHERE call_id = ? AND kind = 'auto' AND ack_at IS NULL AND reason LIKE ? ORDER BY id DESC", callId, key + "%");
            if (!old.isEmpty()) {
                var last = NoticeController.odt(old.get(0).get("last_at"));
                if (last != null && last.isAfter(now.minusMinutes(2))) {
                    db.update("UPDATE risk_alert SET hits = hits + 1, last_at = ?, text = ?, seg_idx = ?, reason = ? WHERE id = ?", now, cut(text), idx, reason, ((Number) old.get(0).get("id")).longValue());
                    return Map.of("merged", true);
                }
            }
        }
        String team = acc.byId(agentId).map(Accounts.Account::team).orElse(null);
        db.update("INSERT INTO risk_alert (call_id, agent_id, agent_name, team, kind, reason, text, seg_idx, hits, created_at, last_at) VALUES (?,?,?,?,?,?,?,?,1,?,?)", callId, agentId, agentName, team, kind, reason, cut(text), idx, now, now);
        audit.log(agentId, "risk", ("call".equals(kind) ? "팀장 호출: " : "위험 상담 자동 감지: ") + reason + " · " + callId);
        return Map.of("ok", true);
    }
    private static String cut(String t) { return t == null ? null : t.length() > 1000 ? t.substring(0, 1000) : t; }

    static Map<String, Object> row(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", ((Number) r.get("id")).longValue()); m.put("callId", r.get("call_id")); m.put("agentId", r.get("agent_id")); m.put("agentName", r.get("agent_name")); m.put("team", r.get("team"));
        m.put("kind", r.get("kind")); m.put("reason", r.get("reason")); m.put("text", r.get("text")); m.put("segIdx", r.get("seg_idx")); m.put("hits", r.get("hits"));
        m.put("createdAt", NoticeController.odt(r.get("created_at"))); m.put("lastAt", NoticeController.odt(r.get("last_at"))); m.put("ackBy", r.get("ack_by")); m.put("ackAt", NoticeController.odt(r.get("ack_at")));
        return m;
    }
    public List<Map<String, Object>> forCall(String callId) { return db.queryForList("SELECT * FROM risk_alert WHERE call_id = ? ORDER BY id DESC", callId).stream().map(RiskService::row).toList(); }
    /** 팀장은 자기 팀, QA·관리자는 전체 */
    public List<Map<String, Object>> scoped(Accounts.Account me, boolean openOnly, int limit) {
        String q = "SELECT * FROM risk_alert" + (openOnly ? " WHERE ack_at IS NULL" : "") + " ORDER BY id DESC";
        return db.queryForList(q).stream().map(RiskService::row).filter(m -> !"lead".equals(me.role()) || Objects.equals(m.get("team"), me.team())).limit(limit).toList();
    }
    public Map<String, Object> ack(Accounts.Account me, long id) {
        var r = db.queryForList("SELECT * FROM risk_alert WHERE id = ?", id); if (r.isEmpty()) throw com.gsn.wisen.common.ApiException.notFound("알림 " + id);
        var m = row(r.get(0));
        if ("lead".equals(me.role()) && !Objects.equals(m.get("team"), me.team())) throw com.gsn.wisen.common.ApiException.bad("다른 팀 알림입니다");
        if (m.get("ackAt") == null) { db.update("UPDATE risk_alert SET ack_by = ?, ack_at = ? WHERE id = ?", me.name(), OffsetDateTime.now(), id); audit.log(me.id(), "risk", "위험 상담 알림 확인: " + m.get("reason") + " · " + m.get("callId")); }
        return Map.of("ok", true);
    }
}
