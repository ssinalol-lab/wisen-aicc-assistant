package com.gsn.wisen.knowledge;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.common.AuditEntity;
import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.*;

/** IF-11 KMS 검색, IF-13 추천 피드백, IF-14 지식·유형 관리. */
@io.swagger.v3.oas.annotations.tags.Tag(name = "시스템")
@RestController
@RequestMapping("/api/v1")
public class KnowledgeController {
    private final com.gsn.wisen.integration.ai.AiEngines ai;
    private final KnowledgeService ks; private final ImportService imp; private final SearchEngine engine; private final Accounts acc; private final Audit audit;

    public KnowledgeController(KnowledgeService ks, ImportService imp, SearchEngine engine, Accounts acc, Audit audit, com.gsn.wisen.integration.ai.AiEngines ai) {
        this.ks = ks; this.imp = imp; this.engine = engine; this.acc = acc; this.audit = audit; this.ai = ai;
    }

    // ----- 검색 -----
    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 검색 (원격 AI 엔진이면 엔진 /kms/search)", description = "권한: 로그인")
    @GetMapping("/kms/search")
    public Map<String, Object> search(@RequestParam String q, @RequestParam(required = false) Integer topK) {
        long t0 = System.nanoTime();
        var query = engine.qOfText(q);
        if (ai.remote() && q != null && !q.isBlank()) {
            // 원격 AI 엔진 /kms/search (실패하면 AiEngines 가 내장 검색으로 대체, status=fallback)
            int k0 = topK == null ? 6 : Math.max(1, Math.min(20, topK));
            var r = ai.search(new com.gsn.wisen.integration.ai.AiApi.SearchRequest(q.length() > 500 ? q.substring(0, 500) : q, k0, null));
            List<Map<String, Object>> items = new java.util.ArrayList<>();
            for (var it : r.items()) { var d = engine.doc(it.kms_no()); if (d == null) continue; var m = hit(new Hit(d, it.score(), 0, 0, ""), query, 1); m.put("score", (int) Math.round(100 * it.score())); m.put("related", it.related()); m.put("representative", it.representative()); items.add(m); }
            return Map.of("items", items, "tokens", query.keySet(), "ms", (System.nanoTime() - t0) / 1e6, "engine", Map.of("status", r.status(), "ms", r.elapsed_ms()));
        }
        List<Hit> rs = engine.search(query, q);
        int k = topK == null ? 6 : Math.max(1, Math.min(20, topK));
        List<Map<String, Object>> items = rs.stream().limit(k).map(r -> hit(r, query, rs.isEmpty() ? 1 : rs.get(0).s())).toList();
        return Map.of("items", items, "tokens", query.keySet(), "ms", (System.nanoTime() - t0) / 1e6);
    }

    public Map<String, Object> hit(Hit r, Map<String, Double> q, double mx) {
        Map<String, Object> m = new LinkedHashMap<>(doc(r.d()));
        m.put("score", (int) Math.round(100 * r.s() / (mx == 0 ? 1 : mx)));
        m.put("raw", r.s()); m.put("keywordScore", r.bm()); m.put("vectorScore", r.cos());
        m.put("evidence", engine.evidence(r, q)); m.put("lead", Text.lead(r.d().a()));
        return m;
    }

    public static Map<String, Object> doc(Doc d) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("n", d.n()); m.put("title", d.t()); m.put("answer", d.a()); m.put("path", d.p()); m.put("code", d.c()); m.put("channel", d.ch());
        m.put("conflict", d.x()); m.put("date", d.d()); m.put("dup", d.dup()); m.put("source", d.src()); m.put("kind", d.k());
        return m;
    }

    // ----- KMS -----
    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 목록 (q 검색어, code 상담유형, kind faq·doc)", description = "권한: 로그인")
    @GetMapping("/kms")
    public List<Map<String, Object>> kmsList(@RequestParam(required = false) String q, @RequestParam(required = false) String code, @RequestParam(required = false) String kind) {
        return ks.docs().stream().filter(d -> code == null || code.isBlank() || code.equals(d.c())).filter(d -> kind == null || kind.isBlank() || kind.equals(d.k()))
                .filter(d -> q == null || q.isBlank() || (d.t() + " " + d.a() + " " + d.p() + " " + d.n()).toLowerCase(Locale.ROOT).contains(q.toLowerCase(Locale.ROOT)))
                .map(KnowledgeController::doc).toList();
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 한 건", description = "권한: 로그인")
    @GetMapping("/kms/{n}")
    public Map<String, Object> kms(@PathVariable int n) {
        return ks.docs().stream().filter(d -> d.n() == n).findFirst().map(KnowledgeController::doc).orElseThrow(() -> ApiException.notFound("지식 #" + n));
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 신규 등록", description = "권한: km")
    @PostMapping("/kms")
    public Map<String, Object> createKms(@RequestBody KnowledgeService.KmsInput in) { var a = acc.require("km"); return doc(ks.saveKms(new KnowledgeService.KmsInput(null, in.title(), in.answer(), in.code(), in.channel(), in.conflict(), in.kind()), a.id())); }

    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 수정", description = "권한: km")
    @PutMapping("/kms/{n}")
    public Map<String, Object> updateKms(@PathVariable int n, @RequestBody KnowledgeService.KmsInput in) { var a = acc.require("km"); return doc(ks.saveKms(new KnowledgeService.KmsInput(n, in.title(), in.answer(), in.code(), in.channel(), in.conflict(), in.kind()), a.id())); }

    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 삭제", description = "권한: km")
    @DeleteMapping("/kms/{n}")
    public void deleteKms(@PathVariable int n) { ks.deleteKms(n, acc.require("km").id()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 원본으로 되돌리기", description = "권한: km")
    @PostMapping("/kms/{n}:revert")
    public Map<String, Object> revert(@PathVariable int n) throws Exception { return doc(ks.revertKms(n, acc.require("km").id())); }

    @io.swagger.v3.oas.annotations.Operation(summary = "BMT 원본과 현재 KMS·상담유형 비교 (추가·수정·삭제)", description = "권한: km")
    @GetMapping("/kms/baseline")
    public Map<String, Object> baseline() { acc.require("km"); return ks.baselineDiff(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "KMS·상담유형 전체를 BMT 원본으로 복구 (추가분 삭제·수정분·삭제분 복구, AI 엔진 재색인)", description = "권한: km")
    @PostMapping("/kms:restore-baseline")
    public Map<String, Object> restoreBaseline() { return ks.restoreBaseline(acc.require("km").id()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "KMS 내보내기 (xlsx)", description = "권한: km")
    @GetMapping("/kms:export")
    public ResponseEntity<byte[]> export() {
        StringBuilder sb = new StringBuilder("﻿No,제목,상담유형,소분류 코드,채널,답변,상충 메모\n");
        for (Doc d : ks.docs()) sb.append(String.join(",", List.of(String.valueOf(d.n()), csv(d.t()), csv(d.p()), csv(d.c()), csv(d.ch()), csv(d.a()), csv(d.x())))).append('\n');
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"kms.csv\"").header(HttpHeaders.CONTENT_TYPE, "text/csv; charset=utf-8").body(sb.toString().getBytes(StandardCharsets.UTF_8));
    }

    private static String csv(String s) { return "\"" + (s == null ? "" : s.replace("\"", "\"\"")) + "\""; }

    @io.swagger.v3.oas.annotations.Operation(summary = "파일 반영 미리보기 (kind = kms·type, 신규·변경·삭제)", description = "권한: km")
    @PostMapping(value = "/import:preview", consumes = "multipart/form-data")
    public ImportService.Preview preview(@RequestParam String kind, @RequestParam MultipartFile file) throws Exception { acc.require("km"); return imp.preview(kind, file); }

    @io.swagger.v3.oas.annotations.Operation(summary = "미리보기 반영 후 재색인", description = "권한: km")
    @PostMapping("/import/{id}:apply")
    public Map<String, Object> apply(@PathVariable String id) { return imp.apply(id, acc.require("km").id()); }

    // ----- 상담유형 -----
    @io.swagger.v3.oas.annotations.Operation(summary = "상담유형 목록 (유형별 지식 수)", description = "권한: 로그인")
    @GetMapping("/consult-types")
    public List<Map<String, Object>> types() { return ks.typeRows(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "상담유형 추가", description = "권한: km")
    @PostMapping("/consult-types")
    public TypeCode createType(@RequestBody KnowledgeService.TypeInput in) { return ks.saveType(in, acc.require("km").id()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "상담유형 수정", description = "권한: km")
    @PutMapping("/consult-types/{code}")
    public TypeCode updateType(@PathVariable String code, @RequestBody KnowledgeService.TypeInput in) { return ks.saveType(new KnowledgeService.TypeInput(code, in.large(), in.middle(), in.small()), acc.require("km").id()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "상담유형 삭제", description = "권한: km")
    @DeleteMapping("/consult-types/{code}")
    public void deleteType(@PathVariable String code) { ks.deleteType(code, acc.require("km").id()); }

    // ----- 검색 설정·사전·색인 -----
    public record SettingsInput(Double alpha, Integer topk, Double minScore, String synonyms, String terms) {}

    @io.swagger.v3.oas.annotations.Operation(summary = "검색·학습 설정 (키워드↔의미 비율, 추천 개수, 최소 적합도, 동의어, 업무용어)", description = "권한: 로그인")
    @GetMapping("/search/settings")
    public SettingEntity settings() { return ks.setting(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "검색·학습 설정 저장", description = "권한: km")
    @PutMapping("/search/settings")
    public SettingEntity saveSettings(@RequestBody SettingsInput in) { return ks.saveSettings(in.alpha(), in.topk(), in.minScore(), in.synonyms(), in.terms(), acc.require("km").id()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "색인 상태 (문서·조각 수)", description = "권한: 로그인")
    @GetMapping("/search/index")
    public SearchEngine.Stats index() { return engine.stats(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "다시 학습 (재색인)", description = "권한: km")
    @PostMapping("/search/index:rebuild")
    public SearchEngine.Stats rebuild() { var a = acc.require("km"); var s = ks.reindex(); audit.log(a.id(), "search", "다시 학습 (재색인): 조각 " + s.chunks() + "개"); return s; }

    @io.swagger.v3.oas.annotations.Operation(summary = "추천 피드백 누적", description = "권한: 로그인")
    @GetMapping("/search/feedback")
    public List<Map<String, Object>> feedback() {
        List<Map<String, Object>> out = new ArrayList<>();
        ks.feedbackMap().forEach((n, v) -> { var d = engine.doc(n); out.add(Map.of("n", n, "title", d == null ? "" : d.t(), "score", v)); });
        return out;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "추천 피드백 초기화", description = "권한: km")
    @DeleteMapping("/search/feedback")
    public void resetFeedback() { ks.resetFeedback(acc.require("km").id()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "변경 이력 (target 필터)", description = "권한: 로그인")
    @GetMapping("/audit-logs")
    public List<AuditEntity> audit(@RequestParam(required = false) String target) {
        // 감사 로그 전체는 시스템 권한, 검색 설정 이력(target=search)은 지식 관리 권한으로 본다.
        if (!acc.features(acc.me()).contains("sys")) { acc.require("km"); target = "search"; }
        return audit.recent(target);
    }
}
