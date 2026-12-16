package com.gsn.wisen.account;

import com.gsn.wisen.common.Audit;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@io.swagger.v3.oas.annotations.tags.Tag(name = "계정·권한")
@RestController
@RequestMapping("/api/v1")
public class AccountController {
    private final Accounts accounts; private final Audit audit;
    public AccountController(Accounts accounts, Audit audit) { this.accounts = accounts; this.audit = audit; }

    /** 시연 계정 선택용: 활성 사용자만. */
    @io.swagger.v3.oas.annotations.Operation(summary = "로그인 창의 시연 계정 목록 (활성 계정)", description = "권한: 없음")
    @GetMapping("/accounts")
    public List<Map<String, Object>> list() { return accounts.all().stream().filter(Accounts.Account::active).map(accounts::view).toList(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "현재 사용자와 기능 권한", description = "권한: 로그인")
    @GetMapping("/me")
    public Map<String, Object> me() { return accounts.view(accounts.me()); }

    // ----- 통합 어드민: 사용자·권한 -----
    @io.swagger.v3.oas.annotations.Operation(summary = "사용자 목록 (비활성 포함)", description = "권한: users")
    @GetMapping("/admin/users")
    public List<Map<String, Object>> users() { accounts.require("users"); return accounts.all().stream().map(accounts::view).toList(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "사용자 추가", description = "권한: users")
    @PostMapping("/admin/users")
    public Map<String, Object> create(@RequestBody Accounts.UserInput in) {
        var me = accounts.require("users"); var a = accounts.saveUser(null, in, true);
        audit.log(me.id(), "user", "사용자 등록: " + a.id() + " " + a.name() + " (" + Accounts.ROLE_NAME.get(a.role()) + ", " + a.team() + ")");
        return accounts.view(a);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "사용자 수정 (이름·팀·역할·사용 여부)", description = "권한: users")
    @PutMapping("/admin/users/{id}")
    public Map<String, Object> update(@PathVariable String id, @RequestBody Accounts.UserInput in) {
        var me = accounts.require("users"); var a = accounts.saveUser(id, in, false);
        audit.log(me.id(), "user", "사용자 수정: " + a.id() + " " + a.name() + " · " + Accounts.ROLE_NAME.get(a.role()) + " · " + a.team() + (a.active() ? "" : " · 비활성"));
        return accounts.view(a);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "역할별 기능 권한표", description = "권한: users")
    @GetMapping("/admin/roles")
    public Map<String, Object> roles() {
        accounts.require("users");
        List<Map<String, Object>> roles = new ArrayList<>();
        for (String r : Accounts.ROLES) roles.add(Map.of("role", r, "name", Accounts.ROLE_NAME.get(r), "features", accounts.roleFeatures(r),
                "users", accounts.all().stream().filter(a -> a.role().equals(r) && a.active()).count()));
        List<Map<String, String>> feats = new ArrayList<>();
        Accounts.FEATURE_NAME.forEach((k, v) -> feats.add(Map.of("code", k, "name", v)));
        return Map.of("roles", roles, "features", feats);
    }

    public record RoleInput(List<String> features) {}

    @io.swagger.v3.oas.annotations.Operation(summary = "역할의 기능 권한 저장", description = "권한: users")
    @PutMapping("/admin/roles/{role}")
    public Map<String, Object> saveRole(@PathVariable String role, @RequestBody RoleInput in) {
        var me = accounts.require("users"); var f = accounts.saveRole(role, in.features() == null ? List.of() : in.features());
        audit.log(me.id(), "role", "권한 변경: " + Accounts.ROLE_NAME.get(role) + " → " + f.stream().map(Accounts.FEATURE_NAME::get).toList());
        return Map.of("role", role, "features", f);
    }
}
