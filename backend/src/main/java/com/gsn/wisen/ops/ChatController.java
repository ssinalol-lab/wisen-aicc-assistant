package com.gsn.wisen.ops;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.call.CallService;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.time.OffsetDateTime;
import java.util.*;

/** 팀장 문의 채팅: 상담사가 통화 중 팀장에게 묻고, 팀장·QA·관리자가 실시간 모니터링에서 코칭 메시지를 보낸다. 통화 단위, 마스킹 후 저장, 고객에게는 가지 않는다 */
@io.swagger.v3.oas.annotations.tags.Tag(name = "공지·실시간 코칭")
@RestController
@RequestMapping("/api/v1")
public class ChatController {
    private final Accounts acc; private final CallService calls; private final JdbcTemplate db; private final Audit audit;
    public ChatController(Accounts acc, CallService calls, JdbcTemplate db, Audit audit) { this.acc = acc; this.calls = calls; this.db = db; this.audit = audit; }

    public record ChatInput(String text) {}

    private boolean coach(Accounts.Account me) { return acc.features(me).contains("coach"); }
    /** 상담사는 자기 통화만, 팀장은 자기 팀 통화, QA·관리자는 전체 */
    private String side(Accounts.Account me, CallService.Session s) {
        if (me.id().equals(s.agentId)) return "agent";
        if (coach(me) && (!"lead".equals(me.role()) || acc.byId(s.agentId).map(a -> Objects.equals(a.team(), me.team())).orElse(false))) return "coach";
        throw ApiException.forbidden();
    }
    private static Map<String, Object> row(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", ((Number) r.get("id")).longValue()); m.put("callId", r.get("call_id")); m.put("agentId", r.get("agent_id")); m.put("team", r.get("team"));
        m.put("fromId", r.get("from_id")); m.put("fromName", r.get("from_name")); m.put("side", r.get("side")); m.put("text", r.get("text"));
        m.put("at", NoticeController.odt(r.get("created_at"))); m.put("readAt", NoticeController.odt(r.get("read_at")));
        return m;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "통화의 팀장 문의 채팅", description = "권한: console(담당 상담사) · coach(팀장은 자기 팀)")
    @GetMapping("/calls/{id}/chat")
    public List<Map<String, Object>> list(@PathVariable String id) {
        var me = acc.require("console"); side(me, calls.get(id));
        return db.queryForList("SELECT * FROM chat_msg WHERE call_id = ? ORDER BY id", id).stream().map(ChatController::row).toList();
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "팀장 문의 / 코칭 메시지 보내기 (마스킹 후 저장)", description = "권한: console(담당 상담사) · coach")
    @PostMapping("/calls/{id}/chat")
    public Map<String, Object> send(@PathVariable String id, @RequestBody ChatInput in) {
        var me = acc.require("console"); var s = calls.get(id); String sd = side(me, s);
        if (in.text() == null || in.text().isBlank()) throw ApiException.bad("내용을 입력하세요");
        String t = com.gsn.wisen.engine.Text.mask(in.text().strip()).text(); if (t.length() > 1000) t = t.substring(0, 1000);
        String team = acc.byId(s.agentId).map(Accounts.Account::team).orElse(null);
        db.update("INSERT INTO chat_msg (call_id, agent_id, team, from_id, from_name, side, text, created_at) VALUES (?,?,?,?,?,?,?,?)", s.id, s.agentId, team, me.id(), me.name(), sd, t, OffsetDateTime.now());
        // 상대편 글은 답을 쓰는 순간 읽은 것으로
        db.update("UPDATE chat_msg SET read_at = ? WHERE call_id = ? AND side <> ? AND read_at IS NULL", OffsetDateTime.now(), s.id, sd);
        audit.log(me.id(), "chat", ("agent".equals(sd) ? "팀장 문의: " : "코칭 메시지: ") + s.agentName + " · " + s.id);
        return Map.of("ok", true);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "상대편 메시지 읽음 처리", description = "권한: console(담당 상담사) · coach")
    @PostMapping("/calls/{id}/chat:read")
    public Map<String, Object> read(@PathVariable String id) {
        var me = acc.require("console"); String sd = side(me, calls.get(id));
        int n = db.update("UPDATE chat_msg SET read_at = ? WHERE call_id = ? AND side <> ? AND read_at IS NULL", OffsetDateTime.now(), id, sd);
        return Map.of("read", n);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "팀장 받은 문의 (읽지 않은 상담사 문의가 있는 통화)", description = "권한: coach. 팀장은 자기 팀")
    @GetMapping("/chat/inbox")
    public List<Map<String, Object>> inbox() {
        var me = acc.require("coach");
        var rows = db.queryForList("SELECT * FROM chat_msg WHERE side = 'agent' AND read_at IS NULL ORDER BY id DESC");
        Map<String, Map<String, Object>> by = new LinkedHashMap<>();
        for (var r : rows) {
            if ("lead".equals(me.role()) && !Objects.equals(r.get("team"), me.team())) continue;
            String cid = String.valueOf(r.get("call_id"));
            var g = by.get(cid);
            if (g == null) { g = new LinkedHashMap<>(row(r)); g.put("unread", 0); g.put("agentName", r.get("from_name")); by.put(cid, g); }
            g.put("unread", (Integer) g.get("unread") + 1);
        }
        return new ArrayList<>(by.values());
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "상담사: 읽지 않은 코칭 메시지 수 (이 통화)", description = "권한: console")
    @GetMapping("/calls/{id}/chat/unread")
    public Map<String, Object> unread(@PathVariable String id) {
        var me = acc.require("console"); String sd = side(me, calls.get(id));
        Integer n = db.queryForObject("SELECT COUNT(*) FROM chat_msg WHERE call_id = ? AND side <> ? AND read_at IS NULL", Integer.class, id, sd);
        return Map.of("unread", n == null ? 0 : n);
    }
}
