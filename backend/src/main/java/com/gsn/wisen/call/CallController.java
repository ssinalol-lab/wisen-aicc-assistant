package com.gsn.wisen.call;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.knowledge.KnowledgeService;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** IF-10 상담 화면 실시간(REST 제어 + STOMP 수신), IF-12 요약 확정, IF-13 추천 피드백. */
@io.swagger.v3.oas.annotations.tags.Tag(name = "상담 지원")
@RestController
@RequestMapping("/api/v1/calls")
public class CallController {
    private final com.gsn.wisen.assist.AssistService assist;
    private SimilarCases similar;
    @org.springframework.beans.factory.annotation.Autowired
    public void setSimilar(SimilarCases x) { this.similar = x; }
    private final CallService calls; private final KnowledgeService ks; private final Accounts acc; private final com.gsn.wisen.integration.stt.SttStreamer stt;
    public CallController(CallService calls, KnowledgeService ks, Accounts acc, com.gsn.wisen.integration.stt.SttStreamer stt, com.gsn.wisen.assist.AssistService assist) { this.assist = assist; this.calls = calls; this.ks = ks; this.acc = acc; this.stt = stt; }

    /** 통화 내용을 바꾸는 요청은 그 통화의 담당 상담사(또는 관리자)만 */
    private CallService.Session own(String id) {
        var me = acc.require("console"); var s = calls.get(id);
        if (!me.id().equals(s.agentId) && !"admin".equals(me.role())) throw com.gsn.wisen.common.ApiException.forbidden();
        return s;
    }

    public record CreateInput(String scenarioId, java.util.List<String> variants) {}
    public record PlayInput(Integer speed) {}
    public record UtteranceInput(String r, String t) {}
    public record ImportInput(String text) {}
    public record FeedbackInput(int kmsNo, int vote) {}

    @io.swagger.v3.oas.annotations.Operation(summary = "통화 세션 만들기 (시나리오 지정)", description = "권한: console")
    @PostMapping
    public Map<String, Object> create(@RequestBody CreateInput in) { acc.require("console"); return calls.snapshot(calls.create(in.scenarioId(), in.variants())); }

    @io.swagger.v3.oas.annotations.Operation(summary = "통화 상태 전체 (재연결 복구용)", description = "권한: 로그인")
    @GetMapping("/{id}/snapshot")
    public Map<String, Object> snapshot(@PathVariable String id) {
        var m = calls.snapshot(calls.get(id));
        // 상담사에게는 AI QA 결과(점수)를 내보내지 않는다. 결과는 QA 담당·관리자가 품질 관리에서 본다
        var me = acc.me(); if (me != null && "agent".equals(me.role())) { m = new java.util.LinkedHashMap<>(m); m.put("qa", null); }
        return m;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "시나리오 재생 시작 (speed 1·2·4·0=즉시)", description = "권한: console")
    @PostMapping("/{id}:play")
    public Map<String, Object> play(@PathVariable String id, @RequestBody(required = false) PlayInput in) { var s = calls.get(id); calls.play(s, in == null ? null : in.speed()); return Map.of("ok", true); }

    @io.swagger.v3.oas.annotations.Operation(summary = "재생 일시정지", description = "권한: console")
    @PostMapping("/{id}:pause")
    public Map<String, Object> pause(@PathVariable String id) { calls.pause(calls.get(id)); return Map.of("ok", true); }

    @io.swagger.v3.oas.annotations.Operation(summary = "한 발화씩 진행 (화면 버튼 없음, 시험·자동화용)", description = "권한: console")
    @PostMapping("/{id}:step")
    public Map<String, Object> step(@PathVariable String id) { calls.step(calls.get(id)); return Map.of("ok", true); }

    @io.swagger.v3.oas.annotations.Operation(summary = "통화 종료 (요약·AI QA 채점 시작, 녹취 송출 중지)", description = "권한: console")
    @PostMapping("/{id}:end")
    public Map<String, Object> end(@PathVariable String id) { stt.stop(id); calls.end(calls.get(id)); return Map.of("ok", true); }

    @io.swagger.v3.oas.annotations.Operation(summary = "발화 직접 입력 (r = c 고객 · a 상담사)", description = "권한: console")
    @PostMapping("/{id}/utterance")
    public Map<String, Object> utterance(@PathVariable String id, @RequestBody UtteranceInput in) { calls.utterance(calls.get(id), in.r(), in.t()); return Map.of("ok", true); }

    @io.swagger.v3.oas.annotations.Operation(summary = "전사 텍스트·Contact Lens JSON 붙여넣기 적재", description = "권한: console")
    @PostMapping("/{id}/segments:import")
    public Map<String, Object> importSegments(@PathVariable String id, @RequestBody ImportInput in) { return Map.of("count", calls.importSegments(calls.get(id), in.text())); }

    public record TypeInput(String code) {}

    @io.swagger.v3.oas.annotations.Operation(summary = "상담유형 상담사 지정 (code=null 이면 AI 자동으로 되돌림)", description = "권한: console. 추천 지식·다음 할 일을 그 유형으로 다시 계산하고, 통화 종료 후면 요약·CCAP 의 상담유형을 바꾼다")
    @PutMapping("/{id}/classification")
    public Map<String, Object> classification(@PathVariable String id, @RequestBody TypeInput in) { return calls.chooseType(own(id), in.code()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "AI Summary 확정 (상담사 수정본)", description = "권한: console")
    @PutMapping("/{id}/summary")
    public Map<String, Object> summary(@PathVariable String id, @RequestBody CallService.SummaryInput in) { return calls.confirmSummary(own(id), in); }

    public record MemoInput(String text) {}

    @io.swagger.v3.oas.annotations.Operation(summary = "상담 메모 저장 (개인정보 마스킹 후 보관, 요약 확정 시 상담 기록에 포함)", description = "권한: console")
    @PutMapping("/{id}/memo")
    public Map<String, Object> memo(@PathVariable String id, @RequestBody MemoInput in) { return calls.saveMemo(own(id), in.text()); }

    @io.swagger.v3.oas.annotations.Operation(summary = "CCAP 저장 데이터 미리보기", description = "권한: console")
    @GetMapping("/{id}/ccap-preview")
    public Map<String, Object> ccap(@PathVariable String id) { return calls.ccapPreview(calls.get(id)); }

    @io.swagger.v3.oas.annotations.Operation(summary = "추천 지식 적합(+1)·부적합(-1) 피드백", description = "권한: console")
    @PostMapping("/{id}/feedback")
    public Map<Integer, Integer> feedback(@PathVariable String id, @RequestBody FeedbackInput in) {
        var r = ks.vote(in.kmsNo(), in.vote(), acc.me().id());
        for (String k : java.util.List.of("doc", "faq")) assist.event(id, k, String.valueOf(in.kmsNo()), "vote", in.vote()); // 추천 이력에도 남긴다
        return r;
    }

    @io.swagger.v3.oas.annotations.Operation(summary = "유사 상담 사례 (비슷한 지난 통화의 문의·처리·결과)", description = "권한: console (담당 상담사). 최대 3건, 마스킹된 내용만")
    @GetMapping("/{id}/similar-cases")
    public java.util.List<SimilarCases.Item> similarCases(@PathVariable String id) {
        var s = own(id); java.util.List<com.gsn.wisen.engine.Model.Line> ls;
        synchronized (calls) { ls = new java.util.ArrayList<>(s.lines); }
        Object cls = s.analysis == null ? null : s.analysis.get("classification");
        Object code = s.chosenType != null ? s.chosenType.get("code") : cls instanceof Map<?, ?> c ? c.get("code") : null;
        return similar.find(id, ls, code == null ? null : String.valueOf(code), 3);
    }
}
