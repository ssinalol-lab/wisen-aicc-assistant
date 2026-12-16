package com.gsn.wisen.call;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 통합 어드민 · 시연 시나리오 관리. 실제 STT 연동 전까지 통화를 흉내 내는 재생용 대본이다.
 * 당일 받은 녹취 전사를 붙여 넣어 새 시나리오로 등록하거나 고칠 수 있다. 운영에서는 데모·교육용으로만 남긴다.
 */
@io.swagger.v3.oas.annotations.tags.Tag(name = "시연 시나리오")
@RestController
@RequestMapping("/api/v1/admin/scenarios")
public class ScenarioController {
    public record LineIn(String r, String t) {}
    public record In(String id, String title, String text, List<LineIn> lines) {}

    private final ScenarioRepos.ScenarioRepo repo; private final ScenarioRepos.LineRepo lines; private final Scenarios scenarios;
    private final Accounts accounts; private final Audit audit;

    public ScenarioController(ScenarioRepos.ScenarioRepo repo, ScenarioRepos.LineRepo lines, Scenarios scenarios, Accounts accounts, Audit audit) {
        this.repo = repo; this.lines = lines; this.scenarios = scenarios; this.accounts = accounts; this.audit = audit;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "시연 시나리오 목록 (줄 수 포함)", description = "권한: km")
    @GetMapping
    public List<Map<String, Object>> list() {
        accounts.require("km");
        return scenarios.all().stream().map(this::view).toList();
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "시연 시나리오 한 건 (대본 줄)", description = "권한: km")
    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable String id) {
        accounts.require("km");
        return view(scenarios.byId(id).orElseThrow(() -> ApiException.notFound("시나리오 " + id)));
    }

    /** 전사 텍스트를 줄 목록으로 나눠 미리 본다 (저장하지 않음). */
    @io.swagger.v3.oas.annotations.Operation(summary = "붙여넣은 전사를 대본 줄로 나누기 (저장 안 함)", description = "권한: km")
    @PostMapping("/parse")
    public List<Map<String, String>> parse(@RequestBody In in) {
        accounts.require("km");
        return toLines(in).stream().map(l -> Map.of("r", l.r(), "t", l.t())).toList();
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "시연 시나리오 추가", description = "권한: km")
    @PostMapping
    @Transactional
    public Map<String, Object> create(@RequestBody In in) {
        var me = accounts.require("km");
        String id = in.id() == null || in.id().isBlank() ? nextId() : in.id().trim().toUpperCase();
        if (!id.matches("[A-Z0-9_-]{1,10}")) throw ApiException.bad("시나리오 ID는 영문 대문자·숫자 10자 이내입니다");
        if (repo.existsById(id) || "NEW".equals(id)) throw ApiException.bad("이미 있는 시나리오 ID입니다: " + id);
        ScenarioEntity e = new ScenarioEntity(); e.id = id; e.sortNo = repo.findAll().stream().mapToInt(s -> s.sortNo).max().orElse(0) + 1;
        save(e, in);
        audit.log(me.id(), "scenario", "시나리오 추가: " + id + " " + e.title);
        return view(scenarios.byId(id).orElseThrow());
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "시연 시나리오 수정", description = "권한: km")
    @PutMapping("/{id}")
    @Transactional
    public Map<String, Object> update(@PathVariable String id, @RequestBody In in) {
        var me = accounts.require("km");
        ScenarioEntity e = repo.findById(id).orElseThrow(() -> ApiException.notFound("시나리오 " + id));
        save(e, in);
        audit.log(me.id(), "scenario", "시나리오 수정: " + id + " " + e.title);
        return view(scenarios.byId(id).orElseThrow());
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "시연 시나리오 삭제", description = "권한: km")
    @DeleteMapping("/{id}")
    @Transactional
    public Map<String, Object> delete(@PathVariable String id) {
        var me = accounts.require("km");
        ScenarioEntity e = repo.findById(id).orElseThrow(() -> ApiException.notFound("시나리오 " + id));
        lines.deleteAll(lines.findAllByScenarioIdOrderBySeq(id)); repo.delete(e);
        repo.flush(); scenarios.reload();
        audit.log(me.id(), "scenario", "시나리오 삭제: " + id + " " + e.title);
        return Map.of("ok", true);
    }

    private void save(ScenarioEntity e, In in) {
        if (in.title() == null || in.title().isBlank()) throw ApiException.bad("제목을 입력하세요");
        List<LineIn> ls = toLines(in);
        if (ls.size() < 2) throw ApiException.bad("대화가 두 줄 이상 있어야 합니다");
        e.title = in.title().trim(); repo.save(e);
        lines.deleteAll(lines.findAllByScenarioIdOrderBySeq(e.id)); lines.flush();
        int seq = 0;
        for (LineIn l : ls) { ScenarioLineEntity x = new ScenarioLineEntity(); x.scenarioId = e.id; x.seq = ++seq; x.role = l.r(); x.text = l.t(); lines.save(x); }
        lines.flush(); scenarios.reload();
    }

    private String nextId() {
        int n = 0; for (ScenarioEntity s : repo.findAll()) { Matcher m = Pattern.compile("^S(\\d+)$").matcher(s.id); if (m.find()) n = Math.max(n, Integer.parseInt(m.group(1))); }
        return String.format("S%02d", n + 1);
    }

    private static final Pattern SPK = Pattern.compile("^\\s*[\\[(]?\\s*(상담사|상담원|agent|a|고객|customer|c)\\s*[\\])]?\\s*[:：]?\\s*(.*)$", Pattern.CASE_INSENSITIVE);

    /** lines 가 오면 그대로, 아니면 text 를 "상담사: …" / "고객: …" 줄로 나눈다. 화자 표시가 없는 줄은 앞 줄에 이어 붙인다. */
    static List<LineIn> toLines(In in) {
        List<LineIn> out = new ArrayList<>();
        if (in.lines() != null && !in.lines().isEmpty()) {
            for (LineIn l : in.lines()) if (l.t() != null && !l.t().isBlank()) out.add(new LineIn("c".equals(l.r()) ? "c" : "a", l.t().trim()));
            return out;
        }
        if (in.text() == null) return out;
        for (String raw : in.text().split("\\r?\\n")) {
            String s = raw.strip(); if (s.isEmpty()) continue;
            s = s.replaceFirst("^\\[?\\d{1,2}:\\d{2}(:\\d{2})?\\]?\\s*", "");
            Matcher m = SPK.matcher(s);
            if (m.matches() && !m.group(2).isBlank()) {
                String who = m.group(1).toLowerCase();
                out.add(new LineIn(who.startsWith("고") || who.startsWith("c") ? "c" : "a", m.group(2).trim()));
            } else if (!out.isEmpty()) {
                LineIn p = out.remove(out.size() - 1); out.add(new LineIn(p.r(), p.t() + " " + s));
            } else out.add(new LineIn("a", s));
        }
        return out;
    }

    private Map<String, Object> view(Scenarios.Scenario s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", s.id()); m.put("title", s.title());
        m.put("lines", s.lines().stream().map(l -> Map.of("r", l.r(), "t", l.t())).toList());
        return m;
    }
}
