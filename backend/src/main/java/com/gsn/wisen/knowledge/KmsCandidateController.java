package com.gsn.wisen.knowledge;

import com.gsn.wisen.account.Accounts;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/** 신규 지식 후보: 배치 초안 → 관리자 승인 */
@io.swagger.v3.oas.annotations.tags.Tag(name = "지식 관리")
@RestController
@RequestMapping("/api/v1/admin/kms-candidates")
public class KmsCandidateController {
    private final KmsCandidates cand; private final Accounts acc;
    public KmsCandidateController(KmsCandidates cand, Accounts acc) { this.cand = cand; this.acc = acc; }
    public record RejectInput(String note) {}

    @Operation(summary = "신규 지식 후보 목록", description = "권한: km. 검토 대기 먼저, 마지막 배치 결과 포함")
    @GetMapping public Map<String, Object> list() { acc.require("km"); return cand.list(); }

    @Operation(summary = "신규 지식 후보 지금 찾기", description = "권한: km. 매일 03시 배치와 같은 작업")
    @PostMapping("/run") public Map<String, Object> run() { return cand.run(acc.require("km").id()); }

    @Operation(summary = "초안 고치기", description = "권한: km")
    @PutMapping("/{id}") public Map<String, Object> edit(@PathVariable long id, @RequestBody KmsCandidates.EditInput in) { acc.require("km"); return cand.edit(id, in); }

    @Operation(summary = "승인 (지식 등록·색인 반영)", description = "권한: km. 본문을 주면 고친 내용으로 등록")
    @PostMapping("/{id}/approve") public Map<String, Object> approve(@PathVariable long id, @RequestBody(required = false) KmsCandidates.EditInput in) { var me = acc.require("km"); return cand.approve(id, in, me.id(), me.name()); }

    @Operation(summary = "반려", description = "권한: km")
    @PostMapping("/{id}/reject") public Map<String, Object> reject(@PathVariable long id, @RequestBody(required = false) RejectInput in) { var me = acc.require("km"); return cand.reject(id, in == null ? "" : in.note(), me.id(), me.name()); }
}
