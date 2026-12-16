package com.gsn.wisen.account;

import com.gsn.wisen.common.Audit;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
@RequestMapping("/api/v1")
public class AccountController {
    private final Accounts accounts; private final Audit audit;
    public AccountController(Accounts accounts, Audit audit) { this.accounts = accounts; this.audit = audit; }

    /** 시연 계정 선택용: 활성 사용자만. */
    @GetMapping("/accounts")
    public List<Map<String, Object>> list() { return accounts.all().stream().filter(Accounts.Account::active).map(accounts::view).toList(); }

    @GetMapping("/me")
    public Map<String, Object> me() { return accounts.view(accounts.me()); }

    // ----- 통합 어드민: 사용자·권한 -----
    @GetMapping("/admin/users")
    public List<Map<String, Object>> users() { accounts.require("users"); return accounts.all().stream().map(accounts::view).toList(); }

    @PostMapping("/admin/users")
    public Map<String, Object> create(@RequestBody Accounts.UserInput in) {
        var me = accounts.require("users"); var a = accounts.saveUser(null, in, true);
        audit.log(me.id(), "user", "사용자 등록: " + a.id() + " " + a.name() + " (" + Accounts.ROLE_NAME.get(a.role()) + ", " + a.team() + ")");
        return accounts.view(a);
    }

    @PutMapping("/admin/users/{id}")
    public Map<String, Object> update(@PathVariable String id, @RequestBody Accounts.UserInput in) {
        var me = accounts.require("users"); var a = accounts.saveUser(id, in, false);
        audit.log(me.id(), "user", "사용자 수정: " + a.id() + " " + a.name() + " · " + Accounts.ROLE_NAME.get(a.role()) + " · " + a.team() + (a.active() ? "" : " · 비활성"));
        return accounts.view(a);
    }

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

    @PutMapping("/admin/roles/{role}")
    public Map<String, Object> saveRole(@PathVariable String role, @RequestBody RoleInput in) {
        var me = accounts.require("users"); var f = accounts.saveRole(role, in.features() == null ? List.of() : in.features());
        audit.log(me.id(), "role", "권한 변경: " + Accounts.ROLE_NAME.get(role) + " → " + f.stream().map(Accounts.FEATURE_NAME::get).toList());
        return Map.of("role", role, "features", f);
    }
}
