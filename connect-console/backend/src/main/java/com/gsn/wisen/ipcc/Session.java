package com.gsn.wisen.ipcc;

import jakarta.servlet.http.*;
import java.io.Serializable;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/** 로그인 계정과 사용 기록. SSO 를 붙일 때는 여기만 바꾸면 된다. */
@Component
public class Session {
    public record Account(String id, String name, String title, String centerId, List<String> perms, String connectUserId) implements Serializable {
        boolean can(String p) { return perms.contains(p); } }
    private final JdbcTemplate db; private final CcProps props; private final ObjectMapper om;
    public Session(JdbcTemplate db, CcProps props, ObjectMapper om) { this.db = db; this.props = props; this.om = om; }

    List<Account> accounts() { return db.query("select id,name,title,center_id,perms,connect_user_id from cc_account where perms<>'' order by sort_no,id", (r, i) -> new Account(r.getString(1), r.getString(2), r.getString(3), r.getString(4), List.of(r.getString(5).split(",")), r.getString(6))); }
    Account me(HttpServletRequest q, String perm) {
        HttpSession s = q.getSession(false); Account a = s == null ? null : (Account) s.getAttribute("cc.account"); boolean was = a != null && a.can("tv");   // 꺼진 TV 연결이 시연 계정으로 바뀌면 안 된다
        if (a != null) { String id = a.id(); a = id.startsWith("tv:") ? tv(id.substring(3), null) : accounts().stream().filter(x -> x.id().equals(id)).findFirst().orElse(null); }   // 권한을 바꾸면 바로 적용된다
        if (a == null && props.demoLogin() && !was) { a = accounts().getFirst(); set(q, a); }
        if (a == null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "로그인이 필요합니다.");
        if (perm != null && !a.can(perm)) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "이 기능을 쓸 권한이 없습니다.");
        return a;
    }
    void set(HttpServletRequest q, Account a) { boolean fresh = q.getSession(false) == null; q.getSession(true).setAttribute("cc.account", a); if (!fresh) q.changeSessionId(); }

    /** TV·외부 조회용 연결 키. 조회 권한만 있고, 키를 끄거나 지우면 바로 막힌다 */
    Account byKey(String key) {
        if (key == null || key.length() < 20) return null;
        for (var row : db.queryForList("select id from cc_ops where kind='wallkey'", String.class)) { Account a = tv(row, key); if (a != null) return a; } return null;
    }
    private Account tv(String id, String key) {
        var l = db.queryForList("select data from cc_ops where kind='wallkey' and id=?", String.class, id); if (l.isEmpty()) return null; var d = om.readTree(l.getFirst());
        if (!d.path("on").asBoolean(false) || key != null && !MessageDigest.isEqual(key.getBytes(StandardCharsets.UTF_8), d.path("key").asString("").getBytes(StandardCharsets.UTF_8))) return null;
        String c = d.path("center").asString(""); return new Account("tv:" + id, d.path("name").asString("TV"), "전광판", c.isEmpty() ? null : c, List.of("live", "stats", "tv"), null);
    }
    void audit(Account a, String action, String detail) { db.update("insert into cc_audit(at,account,action,detail) values(?,?,?,?)", Timestamp.valueOf(LocalDateTime.now(SimSource.KST)), a.name() + " (" + a.title() + ")", action.length() > 40 ? action.substring(0, 40) : action, detail.length() > 500 ? detail.substring(0, 500) : detail); }
}
