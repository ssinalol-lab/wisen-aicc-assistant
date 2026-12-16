package com.gsn.wisen.qa;

import com.gsn.wisen.llm.LlmGateway;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/** IF-15 AI QA 결과·검수·이의, IF-16 평가기준 조회, IF-17 대시보드. */
@RestController
@RequestMapping("/api/v1")
public class QaController {
    private final QaService qa; private final LlmGateway llm;
    public QaController(QaService qa, LlmGateway llm) { this.qa = qa; this.llm = llm; }

    @GetMapping("/qa/results")
    public List<Map<String, Object>> results(@RequestParam(required = false) String agentId, @RequestParam(required = false) String team, @RequestParam(required = false) String status) {
        return qa.list(agentId, team, status);
    }

    @GetMapping("/qa/results/{id}")
    public Map<String, Object> detail(@PathVariable String id) { return qa.detail(id); }

    @PostMapping("/qa/results/{id}/review")
    public Map<String, Object> review(@PathVariable String id, @RequestBody QaService.ReviewInput in) { return qa.review(id, in); }

    @PostMapping("/qa/results/{id}/appeal")
    public Map<String, Object> appeal(@PathVariable String id, @RequestBody QaService.AppealInput in) { return qa.appeal(id, in); }

    @GetMapping("/rubrics/default")
    public Map<String, Object> rubric() { return Map.of("rubric", qa.rubric(), "engine", llm.enabled() ? "llm" : "rule", "model", llm.model()); }

    @PutMapping("/rubrics/default")
    public Rubric saveRubric(@RequestBody QaService.RubricInput in) { return qa.saveRubric(in); }

    @GetMapping("/rubrics/default/versions")
    public List<Map<String, Object>> versions() { return qa.rubricVersions(); }

    @GetMapping("/rubrics/default/versions/{v}")
    public Rubric version(@PathVariable int v) { return qa.rubricVersion(v); }

    @PostMapping("/rubrics/default:rescore")
    public Map<String, Object> rescore() { return qa.rescore(); }

    @GetMapping("/qa/weak-items")
    public List<Map<String, Object>> weak(@RequestParam String agentId) { return qa.weakItems(agentId); }

    @GetMapping("/dashboards/me")
    public Map<String, Object> dashboard() { return qa.dashboard(); }
}
