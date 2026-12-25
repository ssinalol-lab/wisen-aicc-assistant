package com.gsn.wisen.account;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.OffsetDateTime;
import java.util.Set;

/** 사용자별 화면 설정. 로그인한 본인 것만 읽고 쓴다 (예: console-layout = 상담 지원 화면 블록 배치). */
@io.swagger.v3.oas.annotations.tags.Tag(name = "계정·권한")
@RestController
@RequestMapping("/api/v1/me/prefs")
public class PrefController {
    static final Set<String> KEYS = Set.of("console-layout");
    private final Accounts accounts; private final JdbcTemplate db; private final ObjectMapper json;
    public PrefController(Accounts accounts, JdbcTemplate db, ObjectMapper json) { this.accounts = accounts; this.db = db; this.json = json; }

    private static String key(String k) { if (!KEYS.contains(k)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "알 수 없는 설정: " + k); return k; }

    @io.swagger.v3.oas.annotations.Operation(summary = "내 화면 설정 읽기 (없으면 null)", description = "권한: 로그인")
    @GetMapping("/{k}")
    public JsonNode get(@PathVariable String k) {
        var me = accounts.me();
        var r = db.queryForList("SELECT value_json FROM user_pref WHERE user_id = ? AND pref_key = ?", String.class, me.id(), key(k));
        return r.isEmpty() ? tools.jackson.databind.node.NullNode.getInstance() : json.readTree(r.get(0));
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "내 화면 설정 저장 (본문 JSON 그대로, 20KB 이하)", description = "권한: 로그인")
    @PutMapping("/{k}")
    public JsonNode put(@PathVariable String k, @RequestBody JsonNode body) {
        var me = accounts.me(); String kk = key(k), v = json.writeValueAsString(body);
        if (v.length() > 20000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "설정이 너무 큽니다");
        var now = OffsetDateTime.now();
        if (db.update("UPDATE user_pref SET value_json = ?, updated_at = ? WHERE user_id = ? AND pref_key = ?", v, now, me.id(), kk) == 0)
            db.update("INSERT INTO user_pref (user_id, pref_key, value_json, updated_at) VALUES (?, ?, ?, ?)", me.id(), kk, v, now);
        return body;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "내 화면 설정 지우기 (기본값으로)", description = "권한: 로그인")
    @DeleteMapping("/{k}")
    public void delete(@PathVariable String k) { db.update("DELETE FROM user_pref WHERE user_id = ? AND pref_key = ?", accounts.me().id(), key(k)); }
}
