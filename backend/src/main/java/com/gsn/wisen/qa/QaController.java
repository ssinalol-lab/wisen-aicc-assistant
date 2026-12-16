package com.gsn.wisen.qa;

import com.gsn.wisen.llm.LlmGateway;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/** IF-15 AI QA 결과·검수·이의, IF-16 평가기준(루브릭) 관리, IF-17 대시보드. */
@RestController
@RequestMapping("/api/v1")
public class QaController {
    private final QaService qa; private final LlmGateway llm;
    public QaController(QaService qa, LlmGateway llm) { this.qa = qa; this.llm = llm; }

    @GetMapping("/qa/results")
    public List<Map<String, Object>> results(@RequestParam(required = false) String agentId, @RequestParam(required = false) String team,
                                             @RequestParam(required = false) String status, @RequestParam(defaultValue = "false") boolean full) {
        return qa.list(agentId, team, status, full);
    }

    @GetMapping("/qa/stats")
    public List<Map<String, Object>> stats() { return qa.stats(); }

    @GetMapping("/qa/results/{id}")
    public Map<String, Object> detail(@PathVariable String id) { return qa.detail(id); }

    @PostMapping("/qa/results/{id}/review")
    public Map<String, Object> review(@PathVariable String id, @RequestBody QaService.ReviewInput in) { return qa.review(id, in); }

    @PostMapping("/qa/results/{id}/review:undo")
    public Map<String, Object> undo(@PathVariable String id) { return qa.undoReview(id); }

    @PostMapping("/qa/results/{id}/appeal")
    public Map<String, Object> appeal(@PathVariable String id, @RequestBody QaService.AppealInput in) { return qa.appeal(id, in); }

    @PostMapping("/qa/results/{id}/alt-score")
    public Map<String, Object> alt(@PathVariable String id, @RequestBody QaService.AltInput in) { return qa.altScore(id, in); }

    @PostMapping("/qa/results/{id}/llm")
    public Map<String, Object> llmOne(@PathVariable String id) { return qa.llmOne(id); }

    @GetMapping("/qa/weak-items")
    public List<Map<String, Object>> weak(@RequestParam String agentId) { return qa.weakItems(agentId); }

    // ----- 루브릭 -----
    @GetMapping("/rubrics")
    public Map<String, Object> sets() { return qa.rubricSets(); }

    @GetMapping("/rubrics/defaults")
    public Rubric defaults() { return Rubric.defaults(); }

    @PostMapping("/rubrics")
    public Map<String, Object> create(@RequestBody QaService.SetInput in) { return qa.createSet(in); }

    @PutMapping("/rubrics/{id}/meta")
    public Map<String, Object> rename(@PathVariable String id, @RequestBody QaService.SetInput in) { return qa.renameSet(id, in); }

    @PostMapping("/rubrics/{id}/default")
    public Map<String, Object> makeDefault(@PathVariable String id) { return qa.makeDefault(id); }

    @DeleteMapping("/rubrics/{id}")
    public Map<String, Object> delete(@PathVariable String id) { return qa.deleteSet(id); }

    @PutMapping("/rubrics/{id}/teams")
    public Map<String, Object> teams(@PathVariable String id, @RequestBody QaService.TeamsInput in) { return qa.setTeams(id, in); }

    @PutMapping("/rubrics/{id}")
    public Map<String, Object> save(@PathVariable String id, @RequestBody QaService.RubricInput in) { return qa.saveRubric(id, in); }

    @GetMapping("/rubrics/{id}/versions")
    public List<Map<String, Object>> versions(@PathVariable String id) { return qa.rubricVersions(id); }

    @GetMapping("/rubrics/{id}/versions/{v}")
    public Rubric version(@PathVariable String id, @PathVariable int v) { return qa.rubricVersion(id, v); }

    @PostMapping("/rubrics/rescore")
    public Map<String, Object> rescore() { return qa.rescore(); }

    @PostMapping("/rubrics/test")
    public Map<String, Object> test(@RequestBody QaService.TestInput in) { return qa.testScore(in); }

    /** 상담 화면·코칭 화면 공통: 내 팀에 적용되는 루브릭. */
    @GetMapping("/rubrics/mine")
    public Map<String, Object> mine(@RequestParam(required = false) String agentId) {
        var x = qa.setOf(agentId == null ? "" : agentId);
        return Map.of("rubric", x == null ? Rubric.defaults() : x.rubric(), "engine", qa.aiScoring() ? "llm" : "rule", "model", llm.model() == null ? "" : llm.model());
    }

    @GetMapping("/rubrics/default")
    public Map<String, Object> rubric() { return Map.of("rubric", qa.rubric(), "engine", qa.aiScoring() ? "llm" : "rule", "model", llm.model() == null ? "" : llm.model()); }

    @GetMapping("/dashboards/me")
    public Map<String, Object> dashboard() { return qa.dashboard(); }
}
