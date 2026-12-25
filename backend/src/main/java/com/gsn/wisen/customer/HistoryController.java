package com.gsn.wisen.customer;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.call.CallService;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import org.springframework.web.bind.annotation.*;

import java.util.*;

/** 고객 이전 상담: 통화에서 본인확인이 끝난 뒤에만, 그 통화의 담당 상담사·팀장(자기 팀)·QA·관리자가 본다. 처음 조회는 감사 로그에 남긴다 */
@io.swagger.v3.oas.annotations.tags.Tag(name = "공지·실시간 코칭")
@RestController
@RequestMapping("/api/v1")
public class HistoryController {
    private final Accounts acc; private final CallService calls; private final CustomerHistory hist; private final Audit audit;
    private final Set<String> logged = Collections.newSetFromMap(new java.util.concurrent.ConcurrentHashMap<>());
    public HistoryController(Accounts acc, CallService calls, CustomerHistory hist, Audit audit) { this.acc = acc; this.calls = calls; this.hist = hist; this.audit = audit; }

    @io.swagger.v3.oas.annotations.Operation(summary = "고객 이전 상담 이력 (본인확인 뒤)", description = "권한: console(담당 상담사) · coach(팀장은 자기 팀)")
    @GetMapping("/calls/{id}/history")
    public Map<String, Object> history(@PathVariable String id) {
        var me = acc.require("console"); var s = calls.get(id);
        boolean coach = acc.features(me).contains("coach") && (!"lead".equals(me.role()) || acc.byId(s.agentId).map(a -> Objects.equals(a.team(), me.team())).orElse(false));
        if (!me.id().equals(s.agentId) && !coach) throw ApiException.forbidden();
        if (s.custKey == null) return Map.of("verified", false, "items", List.of());
        var items = hist.find(s.custKey, s.id, 20);
        if (logged.add(me.id() + "|" + s.id)) audit.log(me.id(), "history", "고객 이전 상담 조회: " + s.customer + " · " + items.size() + "건 · " + s.id);
        return Map.of("verified", true, "customer", s.customer, "items", items, "source", "데모 DB (운영은 고객사 CRM 연동)");
    }
}
