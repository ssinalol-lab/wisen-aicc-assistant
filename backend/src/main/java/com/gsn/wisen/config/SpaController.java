package com.gsn.wisen.config;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** React 빌드(static/index.html)를 같은 서버에서 제공할 때, 화면 경로를 index.html 로 넘긴다. */
@Controller
public class SpaController {
    @GetMapping({"/", "/dash", "/console", "/qa", "/qa/**", "/kms", "/types", "/index", "/sys", "/acct", "/coaching", "/coach", "/monitor", "/rubric", "/guide", "/help", "/admin", "/admin/**", "/embed", "/embed/**", "/doc/**"})
    public String index() { return "forward:/index.html"; }
}
