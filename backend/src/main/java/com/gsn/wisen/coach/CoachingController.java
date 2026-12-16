package com.gsn.wisen.coach;

import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
@RequestMapping("/api/v1/coachings")
public class CoachingController {
    private final CoachingService svc;
    public CoachingController(CoachingService svc) { this.svc = svc; }

    @GetMapping
    public List<Map<String, Object>> list(@RequestParam(required = false) String agentId, @RequestParam(required = false) String status) { return svc.list(agentId, status); }

    @GetMapping("/acks")
    public Map<String, String> acks() { return svc.ackMap(); }

    @PostMapping("/acks")
    public Map<String, String> ack(@RequestBody CoachingService.DailyAck in) { return svc.ackDaily(in); }

    @PostMapping
    public Map<String, Object> create(@RequestBody CoachingService.CreateInput in) { return svc.create(in); }

    @PostMapping("/{id}:ack")
    public Map<String, Object> ack(@PathVariable long id, @RequestBody(required = false) CoachingService.AckInput in) { return svc.ack(id, in); }

    @PostMapping("/{id}:done")
    public Map<String, Object> done(@PathVariable long id, @RequestBody(required = false) CoachingService.DoneInput in) { return svc.done(id, in); }
}
