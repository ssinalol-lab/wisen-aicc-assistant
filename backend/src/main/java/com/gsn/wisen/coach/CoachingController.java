package com.gsn.wisen.coach;

import org.springframework.web.bind.annotation.*;
import java.util.*;

@io.swagger.v3.oas.annotations.tags.Tag(name = "코칭")
@RestController
@RequestMapping("/api/v1/coachings")
public class CoachingController {
    private final CoachingService svc;
    public CoachingController(CoachingService svc) { this.svc = svc; }

    @io.swagger.v3.oas.annotations.Operation(summary = "코칭 과제 목록 (agentId, status)", description = "권한: 로그인")
    @GetMapping
    public List<Map<String, Object>> list(@RequestParam(required = false) String agentId, @RequestParam(required = false) String status) { return svc.list(agentId, status); }

    @io.swagger.v3.oas.annotations.Operation(summary = "오늘의 코칭 확인 시각 (상담사별)", description = "권한: 로그인")
    @GetMapping("/acks")
    public Map<String, String> acks() { return svc.ackMap(); }

    @io.swagger.v3.oas.annotations.Operation(summary = "오늘의 코칭 확인", description = "권한: 로그인")
    @PostMapping("/acks")
    public Map<String, String> ack(@RequestBody CoachingService.DailyAck in) { return svc.ackDaily(in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "코칭 과제 등록", description = "권한: coach")
    @PostMapping
    public Map<String, Object> create(@RequestBody CoachingService.CreateInput in) { return svc.create(in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "코칭 과제 확인 (상담사)", description = "권한: 로그인")
    @PostMapping("/{id}:ack")
    public Map<String, Object> ack(@PathVariable long id, @RequestBody(required = false) CoachingService.AckInput in) { return svc.ack(id, in); }

    @io.swagger.v3.oas.annotations.Operation(summary = "코칭 과제 완료", description = "권한: coach")
    @PostMapping("/{id}:done")
    public Map<String, Object> done(@PathVariable long id, @RequestBody(required = false) CoachingService.DoneInput in) { return svc.done(id, in); }
}
