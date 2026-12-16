package com.gsn.wisen.qa;

import com.gsn.wisen.llm.LlmGateway;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/** IF-15 AI QA 결과·검수·이의, IF-16 평가기준(루브릭) 관리, IF-17 대시보드. */
@io.swagger.v3.oas.annotations.tags.Tag(name = "평가기준")
@RestController
@RequestMapping("/api/v1")
public class QaController {
    private final QaService qa; private final LlmGateway llm;
    public QaController(QaService qa, LlmGateway llm) { this.qa = qa; this.llm = llm; }

    @io.swagger.v3.oas.annotations.Operation(summary = "AI QA 결과 목록 (역할별 기본 범위, full=true 면 항목 포함)", description = "권한: 로그인")
    @GetMapping("/qa/results")
    public List<Map<String, Object>> results(@RequestParam(required = false) String agentId, @RequestParam(required = false) String team,
                                             @RequestParam(required = false) String status, @RequestParam(defaultValue = "false") boolean full) {
        return qa.list(agentId, team, status, full);
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "대시보드 집계용 통화별 행 (점수·항목·유형·키워드·감정)", description = "권한: 로그인")
    @GetMapping("/qa/stats")
    public List<Map<String, Object>> stats() { return qa.stats(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "QA 결과 상세 (항목별 점수·사유·근거 발화, 전사, AI 원본)", description = "권한: 로그인")
    @GetMapping("/qa/results/{id}")
    public Map<String, Object> detail(@PathVariable String id) { return qa.detail(id); }

    @io.swagger.v3.oas.annotations.Operation(summary = "2차 검수 확정·항목 점수 조정", description = "권한: review")
    @PostMapping("/qa/results/{id}/review")
    public Map<String, Object> review(@PathVariable String id, @RequestBody QaService.ReviewInput in) { return qa.review(id, in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "AI 판정으로 되돌리기", description = "권한: review")
    @PostMapping("/qa/results/{id}/review:undo")
    public Map<String, Object> undo(@PathVariable String id) { return qa.undoReview(id); }

    @io.swagger.v3.oas.annotations.Operation(summary = "이의제기 등록(상담사)·처리 완료(QA)", description = "권한: 로그인")
    @PostMapping("/qa/results/{id}/appeal")
    public Map<String, Object> appeal(@PathVariable String id, @RequestBody QaService.AppealInput in) { return qa.appeal(id, in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "다른 루브릭으로 채점 (저장 안 함)", description = "권한: allqa")
    @PostMapping("/qa/results/{id}/alt-score")
    public Map<String, Object> alt(@PathVariable String id, @RequestBody QaService.AltInput in) { return qa.altScore(id, in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "AI 재채점 (AI 엔진 /qa/score 또는 sLLM)", description = "권한: allqa")
    @PostMapping("/qa/results/{id}/llm")
    public Map<String, Object> llmOne(@PathVariable String id) { return qa.llmOne(id); }

    @io.swagger.v3.oas.annotations.Operation(summary = "상담사 취약 항목 (이행률 낮은 순)", description = "권한: 로그인")
    @GetMapping("/qa/weak-items")
    public List<Map<String, Object>> weak(@RequestParam String agentId) { return qa.weakItems(agentId); }

    // ----- 루브릭 -----
    @io.swagger.v3.oas.annotations.Operation(summary = "루브릭 세트 목록과 적용 팀", description = "권한: 로그인")
    @GetMapping("/rubrics")
    public Map<String, Object> sets() { return qa.rubricSets(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "기본 루브릭 (KSQI 8항목)", description = "권한: 로그인")
    @GetMapping("/rubrics/defaults")
    public Rubric defaults() { return Rubric.defaults(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "새 루브릭 (현재 기준 복사)", description = "권한: rubric")
    @PostMapping("/rubrics")
    public Map<String, Object> create(@RequestBody QaService.SetInput in) { return qa.createSet(in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "루브릭 이름·설명 변경", description = "권한: rubric")
    @PutMapping("/rubrics/{id}/meta")
    public Map<String, Object> rename(@PathVariable String id, @RequestBody QaService.SetInput in) { return qa.renameSet(id, in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "기본 루브릭 지정", description = "권한: rubric")
    @PostMapping("/rubrics/{id}/default")
    public Map<String, Object> makeDefault(@PathVariable String id) { return qa.makeDefault(id); }

    @io.swagger.v3.oas.annotations.Operation(summary = "루브릭 삭제 (기본 루브릭은 불가)", description = "권한: rubric")
    @DeleteMapping("/rubrics/{id}")
    public Map<String, Object> delete(@PathVariable String id) { return qa.deleteSet(id); }

    @io.swagger.v3.oas.annotations.Operation(summary = "적용 팀 지정 (바뀐 팀 재채점)", description = "권한: rubric")
    @PutMapping("/rubrics/{id}/teams")
    public Map<String, Object> teams(@PathVariable String id, @RequestBody QaService.TeamsInput in) { return qa.setTeams(id, in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "루브릭 저장 (새 버전, 재채점)", description = "권한: rubric")
    @PutMapping("/rubrics/{id}")
    public Map<String, Object> save(@PathVariable String id, @RequestBody QaService.RubricInput in) { return qa.saveRubric(id, in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "버전 이력", description = "권한: 로그인")
    @GetMapping("/rubrics/{id}/versions")
    public List<Map<String, Object>> versions(@PathVariable String id) { return qa.rubricVersions(id); }

    @io.swagger.v3.oas.annotations.Operation(summary = "지난 버전 내용", description = "권한: 로그인")
    @GetMapping("/rubrics/{id}/versions/{v}")
    public Rubric version(@PathVariable String id, @PathVariable int v) { return qa.rubricVersion(id, v); }

    @io.swagger.v3.oas.annotations.Operation(summary = "전체 재채점", description = "권한: rubric")
    @PostMapping("/rubrics/rescore")
    public Map<String, Object> rescore() { return qa.rescore(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "시험 채점 (시나리오·응대 변형) 과 평가 프롬프트", description = "권한: rubric")
    @PostMapping("/rubrics/test")
    public Map<String, Object> test(@RequestBody QaService.TestInput in) { return qa.testScore(in); }

    /** 상담 화면·코칭 화면 공통: 내 팀에 적용되는 루브릭. */
    @io.swagger.v3.oas.annotations.Operation(summary = "상담사에게 적용되는 루브릭", description = "권한: 로그인")
    @GetMapping("/rubrics/mine")
    public Map<String, Object> mine(@RequestParam(required = false) String agentId) {
        var x = qa.setOf(agentId == null ? "" : agentId);
        return Map.of("rubric", x == null ? Rubric.defaults() : x.rubric(), "engine", qa.aiScoring() ? "llm" : "rule", "model", llm.model() == null ? "" : llm.model());
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "기본 루브릭과 채점 엔진 상태", description = "권한: 로그인")
    @GetMapping("/rubrics/default")
    public Map<String, Object> rubric() { return Map.of("rubric", qa.rubric(), "engine", qa.aiScoring() ? "llm" : "rule", "model", llm.model() == null ? "" : llm.model()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "내 대시보드 요약", description = "권한: 로그인")
    @GetMapping("/dashboards/me")
    public Map<String, Object> dashboard() { return qa.dashboard(); }
}
