package com.gsn.wisen.assist;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.ApiException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/** Agent Assist 추천 관리 (고객사 12/18 SFR-029): 스크립트, Next Best Action 룰, 추천 이력·통계. */
@Tag(name = "Agent Assist 추천")
@RestController
@RequestMapping("/api/v1")
public class AssistController {
    private final AssistService as; private final Accounts acc;
    public AssistController(AssistService as, Accounts acc) { this.as = as; this.acc = acc; }

    // ----- 스크립트 -----
    @Operation(summary = "스크립트 목록 (단계: open·verify·empathy·guide·hold·close)", description = "권한: 로그인")
    @GetMapping("/assist/scripts")
    public List<ScriptEntity> scripts() { return as.scriptList(); }

    @Operation(summary = "스크립트 추가", description = "권한: km")
    @PostMapping("/assist/scripts")
    public ScriptEntity addScript(@RequestBody ScriptEntity in) { return as.saveScript(null, in, acc.require("km").id()); }

    @Operation(summary = "스크립트 수정", description = "권한: km")
    @PutMapping("/assist/scripts/{id}")
    public ScriptEntity saveScript(@PathVariable int id, @RequestBody ScriptEntity in) { return as.saveScript(id, in, acc.require("km").id()); }

    @Operation(summary = "스크립트 삭제", description = "권한: km")
    @DeleteMapping("/assist/scripts/{id}")
    public void deleteScript(@PathVariable int id) { as.deleteScript(id, acc.require("km").id()); }

    // ----- NBA 룰 -----
    @Operation(summary = "Next Best Action 룰 목록 (조건: always 유형 일치 · keyword 고객 발화 키워드 · neg 부정 감정)", description = "권한: 로그인")
    @GetMapping("/assist/nba-rules")
    public List<NbaRuleEntity> rules() { return as.ruleList(); }

    @Operation(summary = "NBA 룰 추가", description = "권한: km")
    @PostMapping("/assist/nba-rules")
    public NbaRuleEntity addRule(@RequestBody NbaRuleEntity in) { return as.saveRule(null, in, acc.require("km").id()); }

    @Operation(summary = "NBA 룰 수정", description = "권한: km")
    @PutMapping("/assist/nba-rules/{id}")
    public NbaRuleEntity saveRule(@PathVariable int id, @RequestBody NbaRuleEntity in) { return as.saveRule(id, in, acc.require("km").id()); }

    @Operation(summary = "NBA 룰 삭제", description = "권한: km")
    @DeleteMapping("/assist/nba-rules/{id}")
    public void deleteRule(@PathVariable int id) { as.deleteRule(id, acc.require("km").id()); }

    public record PreviewInput(String code, String text, Boolean neg) {}

    @Operation(summary = "룰 미리보기: 상담유형·고객 발화를 넣으면 추천될 스크립트·다음 할 일", description = "권한: km")
    @PostMapping("/assist/preview")
    public Map<String, Object> preview(@RequestBody PreviewInput in) { acc.require("km"); return as.preview(in.code(), in.text(), Boolean.TRUE.equals(in.neg())); }

    // ----- 추천 이력 -----
    public record EventInput(String kind, String ref, String action, Integer value) {}

    @Operation(summary = "상담사 활용 기록 (action: open 원문·근거 열기 · adopt 상담에 활용·복사·처리 완료 · unadopt · vote ±1)", description = "권한: 로그인")
    @PostMapping("/calls/{id}/recommend-events")
    public Map<String, Object> event(@PathVariable String id, @RequestBody EventInput in) {
        acc.me();
        if (in.kind() == null || in.ref() == null || in.action() == null) throw ApiException.bad("kind·ref·action 을 넣으세요");
        return as.event(id, in.kind(), in.ref(), in.action(), in.value());
    }

    @Operation(summary = "통화 한 건의 추천 이력 (추천 결과·근거 문서·클릭·채택)", description = "권한: 로그인")
    @GetMapping("/calls/{id}/recommend-logs")
    public List<Map<String, Object>> callLogs(@PathVariable String id) { acc.me(); return as.callLogs(id); }

    @Operation(summary = "추천 이력 조회 (최근 300건 안에서 상담사·종류·유형·채택 여부 필터)", description = "권한: km")
    @GetMapping("/assist/recommend-logs")
    public List<Map<String, Object>> logs(@RequestParam(required = false) String agentId, @RequestParam(required = false) String kind, @RequestParam(required = false) String code,
                                          @RequestParam(required = false) Boolean adopted, @RequestParam(defaultValue = "100") int limit) {
        acc.require("km"); return as.recent(agentId, kind, code, adopted, limit);
    }

    @Operation(summary = "추천 통계: 추천 건수, 클릭률·채택률, 종류별·상담유형별·지식별·일자별, 보완 대상 지식", description = "권한: km")
    @GetMapping("/assist/recommend-stats")
    public Map<String, Object> stats(@RequestParam(defaultValue = "30") int days) { acc.require("km"); return as.stats(days); }
}
