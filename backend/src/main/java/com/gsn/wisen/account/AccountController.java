package com.gsn.wisen.account;

import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
@RequestMapping("/api/v1")
public class AccountController {
    private final Accounts accounts;
    public AccountController(Accounts accounts) { this.accounts = accounts; }

    @GetMapping("/accounts")
    public List<Map<String, Object>> list() {
        return Accounts.ALL.stream().map(a -> Map.<String, Object>of("id", a.id(), "name", a.name(), "team", a.team(), "role", a.role(),
                "roleName", Accounts.ROLE_NAME.get(a.role()), "features", accounts.features(a))).toList();
    }

    @GetMapping("/me")
    public Map<String, Object> me() {
        var a = accounts.me();
        return Map.of("id", a.id(), "name", a.name(), "team", a.team(), "role", a.role(), "roleName", Accounts.ROLE_NAME.get(a.role()), "features", accounts.features(a));
    }
}
