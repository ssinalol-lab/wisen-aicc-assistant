package com.gsn.wisen.ops;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.call.CallService;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/** 위험 상담 알림 · 실시간 모니터링(팀장·관리자). 팀장은 자기 팀 통화만 본다. 열람·확인은 감사 로그에 남긴다. */
@io.swagger.v3.oas.annotations.tags.Tag(name = "공지·실시간 코칭")
@RestController
@RequestMapping("/api/v1")
public class LiveOpsController {
    private final Accounts acc; private final RiskService risk; private final CallService calls; private final Audit audit; private final JdbcTemplate db;
    public LiveOpsController(Accounts acc, RiskService risk, CallService calls, Audit audit, JdbcTemplate db) { this.acc = acc; this.risk = risk; this.calls = calls; this.audit = audit; this.db = db; }

    public record CallRiskInput(String reason, String note) {}

    @io.swagger.v3.oas.annotations.Operation(summary = "상담사 [팀장 호출] (위험 상담 알림)", description = "권한: console")
    @PostMapping("/calls/{id}/risk")
    public Map<String, Object> call(@PathVariable String id, @RequestBody CallRiskInput in) {
        var me = acc.require("console"); var s = calls.get(id);
        String reason = "상담사 호출" + (in.reason() == null || in.reason().isBlank() ? "" : " · " + in.reason().trim());
        String note = in.note() == null ? null : com.gsn.wisen.engine.Text.mask(in.note()).text();
        return risk.raise(s.id, s.agentId, s.agentName, "call", reason, "상담사 호출", note, null);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "이 통화의 위험 상담 알림 (상담사 카드)", description = "권한: console")
    @GetMapping("/calls/{id}/risk")
    public List<Map<String, Object>> callAlerts(@PathVariable String id) { acc.require("console"); return risk.forCall(id); }

    @io.swagger.v3.oas.annotations.Operation(summary = "위험 상담 알림 목록 (팀장은 자기 팀)", description = "권한: coach")
    @GetMapping("/risk-alerts")
    public List<Map<String, Object>> alerts(@RequestParam(defaultValue = "false") boolean open) { return risk.scoped(acc.require("coach"), open, 100); }

    @io.swagger.v3.oas.annotations.Operation(summary = "위험 상담 알림 확인", description = "권한: coach")
    @PostMapping("/risk-alerts/{id}/ack")
    public Map<String, Object> ack(@PathVariable long id) { return risk.ack(acc.require("coach"), id); }

    // ---------- 실시간 모니터링 ----------
    private boolean mine(Accounts.Account me, String agentId) { return !"lead".equals(me.role()) || acc.byId(agentId).map(a -> Objects.equals(a.team(), me.team())).orElse(false); }

    @io.swagger.v3.oas.annotations.Operation(summary = "진행 중인 통화 (팀장은 자기 팀)", description = "권한: coach. 끝난 지 10분 안의 통화도 함께")
    @GetMapping("/monitor/calls")
    public List<Map<String, Object>> live() {
        var me = acc.require("coach"); long now = System.currentTimeMillis();
        Map<String, Long> open = new HashMap<>();
        for (var a : risk.scoped(me, true, 500)) open.merge(String.valueOf(a.get("callId")), 1L, Long::sum);
        List<Map<String, Object>> out = new ArrayList<>();
        for (var s : calls.all()) {
            if (s.startedAt == 0 || !mine(me, s.agentId) || (s.ended && now - s.endedAt > 600_000)) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("callId", s.id); m.put("agentId", s.agentId); m.put("agentName", s.agentName); m.put("team", acc.byId(s.agentId).map(Accounts.Account::team).orElse(""));
            m.put("status", s.status); m.put("ended", s.ended); m.put("startedAt", s.startedAt); m.put("customer", s.customer); m.put("title", s.title); m.put("lines", s.segments.size());
            var a = s.analysis; Object cls = a == null ? null : a.get("classification");
            m.put("type", cls instanceof Map<?, ?> c ? c.get("small") : null);
            Object ta = a == null ? null : a.get("ta"); m.put("emotion", ta instanceof Map<?, ?> t ? t.get("emotion") : null);
            m.put("openAlerts", open.getOrDefault(s.id, 0L));
            out.add(m);
        }
        out.sort(Comparator.comparing((Map<String, Object> m) -> -((Long) m.get("openAlerts"))).thenComparing(m -> -((Number) m.get("startedAt")).longValue()));
        return out;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "통화 실시간 열람 (감사 로그)", description = "권한: coach. 팀장은 자기 팀 통화만")
    @PostMapping("/monitor/calls/{id}/view")
    public Map<String, Object> view(@PathVariable String id) {
        var me = acc.require("coach"); var s = calls.get(id);
        if (!mine(me, s.agentId)) throw ApiException.bad("다른 팀 통화는 볼 수 없습니다");
        audit.log(me.id(), "monitor", "통화 실시간 열람: " + s.agentName + " · " + s.id);
        return calls.snapshot(s);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "열람 중인 통화 새로 고침 (감사 로그 없음)", description = "권한: coach. 팀장은 자기 팀 통화만")
    @GetMapping("/monitor/calls/{id}")
    public Map<String, Object> peek(@PathVariable String id) {
        var me = acc.require("coach"); var s = calls.get(id);
        if (!mine(me, s.agentId)) throw ApiException.bad("다른 팀 통화는 볼 수 없습니다");
        return calls.snapshot(s);
    }

    // ---------- 감지 단어 사전 ----------
    @io.swagger.v3.oas.annotations.Operation(summary = "위험 감지 단어 사전", description = "권한: coach")
    @GetMapping("/admin/risk-rules")
    public List<Map<String, Object>> rules() { acc.require("coach"); risk.reload(); return risk.rules(); }

    public record RuleInput(String name, String keywords, Boolean active, Integer sortNo) {}

    @io.swagger.v3.oas.annotations.Operation(summary = "위험 감지 단어 저장 (id 없으면 추가)", description = "권한: coach")
    @PutMapping("/admin/risk-rules/{id}")
    public Map<String, Object> saveRule(@PathVariable long id, @RequestBody RuleInput in) {
        var me = acc.require("coach");
        if (in.name() == null || in.name().isBlank() || in.keywords() == null || in.keywords().isBlank()) throw ApiException.bad("이유와 단어를 입력하세요");
        String kw = String.join("|", Arrays.stream(in.keywords().split("[|\\n,]")).map(String::trim).filter(x -> !x.isEmpty()).distinct().toList());
        if (id > 0) db.update("UPDATE risk_rule SET name=?, keywords=?, active=?, sort_no=? WHERE id=?", in.name().trim(), kw, !Boolean.FALSE.equals(in.active()), in.sortNo() == null ? 0 : in.sortNo(), id);
        else db.update("INSERT INTO risk_rule (name, keywords, active, sort_no) VALUES (?,?,?,?)", in.name().trim(), kw, !Boolean.FALSE.equals(in.active()), in.sortNo() == null ? 0 : in.sortNo());
        risk.reload(); audit.log(me.id(), "risk", "위험 감지 단어 저장: " + in.name());
        return Map.of("ok", true);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "위험 감지 단어 삭제", description = "권한: coach")
    @DeleteMapping("/admin/risk-rules/{id}")
    public Map<String, Object> delRule(@PathVariable long id) { var me = acc.require("coach"); db.update("DELETE FROM risk_rule WHERE id = ?", id); risk.reload(); audit.log(me.id(), "risk", "위험 감지 단어 삭제: " + id); return Map.of("ok", true); }
}
