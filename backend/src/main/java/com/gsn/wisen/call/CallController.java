package com.gsn.wisen.call;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.knowledge.KnowledgeService;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** IF-10 상담 화면 실시간(REST 제어 + STOMP 수신), IF-12 요약 확정, IF-13 추천 피드백. */
@RestController
@RequestMapping("/api/v1/calls")
public class CallController {
    private final CallService calls; private final KnowledgeService ks; private final Accounts acc; private final com.gsn.wisen.integration.stt.SttStreamer stt;
    public CallController(CallService calls, KnowledgeService ks, Accounts acc, com.gsn.wisen.integration.stt.SttStreamer stt) { this.calls = calls; this.ks = ks; this.acc = acc; this.stt = stt; }

    public record CreateInput(String scenarioId) {}
    public record PlayInput(Integer speed) {}
    public record UtteranceInput(String r, String t) {}
    public record ImportInput(String text) {}
    public record FeedbackInput(int kmsNo, int vote) {}

    @PostMapping
    public Map<String, Object> create(@RequestBody CreateInput in) { acc.require("console"); return calls.snapshot(calls.create(in.scenarioId())); }

    @GetMapping("/{id}/snapshot")
    public Map<String, Object> snapshot(@PathVariable String id) { return calls.snapshot(calls.get(id)); }

    @PostMapping("/{id}:play")
    public Map<String, Object> play(@PathVariable String id, @RequestBody(required = false) PlayInput in) { var s = calls.get(id); calls.play(s, in == null ? null : in.speed()); return Map.of("ok", true); }

    @PostMapping("/{id}:pause")
    public Map<String, Object> pause(@PathVariable String id) { calls.pause(calls.get(id)); return Map.of("ok", true); }

    @PostMapping("/{id}:step")
    public Map<String, Object> step(@PathVariable String id) { calls.step(calls.get(id)); return Map.of("ok", true); }

    @PostMapping("/{id}:end")
    public Map<String, Object> end(@PathVariable String id) { stt.stop(id); calls.end(calls.get(id)); return Map.of("ok", true); }

    @PostMapping("/{id}/utterance")
    public Map<String, Object> utterance(@PathVariable String id, @RequestBody UtteranceInput in) { calls.utterance(calls.get(id), in.r(), in.t()); return Map.of("ok", true); }

    @PostMapping("/{id}/segments:import")
    public Map<String, Object> importSegments(@PathVariable String id, @RequestBody ImportInput in) { return Map.of("count", calls.importSegments(calls.get(id), in.text())); }

    @PutMapping("/{id}/summary")
    public Map<String, Object> summary(@PathVariable String id, @RequestBody CallService.SummaryInput in) { return calls.confirmSummary(calls.get(id), in); }

    @GetMapping("/{id}/ccap-preview")
    public Map<String, Object> ccap(@PathVariable String id) { return calls.ccapPreview(calls.get(id)); }

    @PostMapping("/{id}/feedback")
    public Map<Integer, Integer> feedback(@PathVariable String id, @RequestBody FeedbackInput in) { return ks.vote(in.kmsNo(), in.vote(), acc.me().id()); }
}
