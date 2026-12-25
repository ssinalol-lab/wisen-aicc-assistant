package com.gsn.wisen.ops;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.sql.Timestamp;
import java.time.OffsetDateTime;
import java.util.*;

/** 공지·뉴스: 팀장·관리자가 등록하고 상담 화면 공지 바에 보인다. 팀장은 자기 팀 공지만, 전체 관리자·QA 는 전체 공지도 관리한다. */
@io.swagger.v3.oas.annotations.tags.Tag(name = "공지·실시간 코칭")
@RestController
@RequestMapping("/api/v1")
public class NoticeController {
    private final Accounts acc; private final JdbcTemplate db; private final Audit audit;
    public NoticeController(Accounts acc, JdbcTemplate db, Audit audit) { this.acc = acc; this.db = db; this.audit = audit; }

    public static OffsetDateTime odt(Object o) { return o == null ? null : o instanceof OffsetDateTime x ? x : o instanceof Timestamp t ? t.toInstant().atOffset(java.time.ZoneOffset.ofHours(9)) : OffsetDateTime.parse(o.toString()); }
    private static Map<String, Object> row(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", ((Number) r.get("id")).longValue()); m.put("title", r.get("title")); m.put("body", r.get("body")); m.put("urgent", Boolean.TRUE.equals(r.get("urgent")));
        m.put("team", r.get("team")); m.put("startsAt", odt(r.get("starts_at"))); m.put("endsAt", odt(r.get("ends_at")));
        m.put("authorName", r.get("author_name")); m.put("createdAt", odt(r.get("created_at"))); m.put("updatedAt", odt(r.get("updated_at")));
        return m;
    }
    private List<Map<String, Object>> all() { return db.queryForList("SELECT * FROM notice ORDER BY urgent DESC, created_at DESC, id DESC").stream().map(NoticeController::row).toList(); }
    private static boolean lead(Accounts.Account me) { return "lead".equals(me.role()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "지금 보일 공지 (내 팀 + 전체, 기간 안)", description = "권한: 로그인")
    @GetMapping("/notices")
    public List<Map<String, Object>> active() {
        var me = acc.me(); var now = OffsetDateTime.now();
        return all().stream().filter(n -> n.get("team") == null || Objects.equals(n.get("team"), me.team()))
            .filter(n -> (n.get("startsAt") == null || !((OffsetDateTime) n.get("startsAt")).isAfter(now)) && (n.get("endsAt") == null || ((OffsetDateTime) n.get("endsAt")).isAfter(now))).toList();
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "공지 관리 목록 (팀장은 자기 팀 공지와 전체 공지)", description = "권한: coach")
    @GetMapping("/admin/notices")
    public List<Map<String, Object>> list() {
        var me = acc.require("coach");
        return all().stream().filter(n -> !lead(me) || n.get("team") == null || Objects.equals(n.get("team"), me.team())).map(n -> { var m = new LinkedHashMap<>(n); m.put("editable", editable(me, n.get("team"))); return (Map<String, Object>) m; }).toList();
    }
    private static boolean editable(Accounts.Account me, Object team) { return !lead(me) || Objects.equals(team, me.team()); }

    public record NoticeInput(String title, String body, Boolean urgent, String team, OffsetDateTime startsAt, OffsetDateTime endsAt) {}

    private Object[] vals(Accounts.Account me, NoticeInput in) {
        if (in.title() == null || in.title().isBlank()) throw ApiException.bad("제목을 입력하세요");
        String team = lead(me) ? me.team() : in.team() == null || in.team().isBlank() ? null : in.team().trim(); // 팀장은 자기 팀에만
        if (in.startsAt() != null && in.endsAt() != null && !in.endsAt().isAfter(in.startsAt())) throw ApiException.bad("끝나는 때가 시작보다 뒤여야 합니다");
        String body = in.body() == null ? "" : in.body();
        return new Object[] { in.title().trim().substring(0, Math.min(120, in.title().trim().length())), body.substring(0, Math.min(4000, body.length())), Boolean.TRUE.equals(in.urgent()), team, in.startsAt(), in.endsAt() };
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "공지 등록", description = "권한: coach (팀장은 자기 팀 공지로만)")
    @PostMapping("/admin/notices")
    public Map<String, Object> create(@RequestBody NoticeInput in) {
        var me = acc.require("coach"); var v = vals(me, in); var now = OffsetDateTime.now();
        db.update("INSERT INTO notice (title, body, urgent, team, starts_at, ends_at, author_id, author_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)", v[0], v[1], v[2], v[3], v[4], v[5], me.id(), me.name(), now, now);
        audit.log(me.id(), "notice", "공지 등록" + (Boolean.TRUE.equals(v[2]) ? " (긴급)" : "") + ": " + v[0] + (v[3] == null ? " · 전체" : " · " + v[3]));
        return Map.of("ok", true);
    }

    private Map<String, Object> one(long id) { var r = db.queryForList("SELECT * FROM notice WHERE id = ?", id); if (r.isEmpty()) throw ApiException.notFound("공지 " + id); return row(r.get(0)); }

    @io.swagger.v3.oas.annotations.Operation(summary = "공지 수정", description = "권한: coach (팀장은 자기 팀 공지만)")
    @PutMapping("/admin/notices/{id}")
    public Map<String, Object> update(@PathVariable long id, @RequestBody NoticeInput in) {
        var me = acc.require("coach"); var old = one(id);
        if (!editable(me, old.get("team"))) throw ApiException.bad("다른 팀이나 전체 공지는 고칠 수 없습니다");
        var v = vals(me, in);
        db.update("UPDATE notice SET title=?, body=?, urgent=?, team=?, starts_at=?, ends_at=?, updated_at=? WHERE id=?", v[0], v[1], v[2], v[3], v[4], v[5], OffsetDateTime.now(), id);
        audit.log(me.id(), "notice", "공지 수정: " + v[0]);
        return Map.of("ok", true);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "공지 삭제", description = "권한: coach (팀장은 자기 팀 공지만)")
    @DeleteMapping("/admin/notices/{id}")
    public Map<String, Object> delete(@PathVariable long id) {
        var me = acc.require("coach"); var old = one(id);
        if (!editable(me, old.get("team"))) throw ApiException.bad("다른 팀이나 전체 공지는 지울 수 없습니다");
        db.update("DELETE FROM notice WHERE id = ?", id);
        audit.log(me.id(), "notice", "공지 삭제: " + old.get("title"));
        return Map.of("ok", true);
    }
}
