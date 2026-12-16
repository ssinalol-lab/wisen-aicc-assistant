package com.gsn.wisen.coach;

import com.gsn.wisen.account.Accounts;
import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import com.gsn.wisen.qa.QaService;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.*;

@Service
public class CoachingService {
    private final CoachingRepo repo; private final Accounts accounts; private final Audit audit; private final QaService qa; private final CoachAckRepo acks;
    public CoachingService(CoachingRepo repo, Accounts accounts, Audit audit, QaService qa, CoachAckRepo acks) { this.repo = repo; this.accounts = accounts; this.audit = audit; this.qa = qa; this.acks = acks; }

    /** 오늘의 코칭 확인 현황 (키: 상담사ID_일자, 값: 확인 시각). */
    public Map<String, String> ackMap() { Map<String, String> m = new LinkedHashMap<>(); for (var a : acks.findAll()) m.put(a.id, a.at); return m; }

    public record DailyAck(String day) {}

    @Transactional
    public Map<String, String> ackDaily(DailyAck in) {
        var me = accounts.me();
        if (!"agent".equals(me.role())) throw ApiException.bad("상담사만 오늘의 코칭을 확인할 수 있습니다");
        if (in.day() == null || !in.day().matches("\\d{4}-\\d{2}-\\d{2}")) throw ApiException.bad("일자 형식이 올바르지 않습니다");
        CoachAckEntity a = new CoachAckEntity(); a.id = me.id() + "_" + in.day(); a.agentId = me.id(); a.day = in.day();
        var t = java.time.LocalDateTime.now(java.time.ZoneId.of("Asia/Seoul")); a.at = String.format("%d-%02d-%02d %02d:%02d", t.getYear(), t.getMonthValue(), t.getDayOfMonth(), t.getHour(), t.getMinute()); a.createdAt = Instant.now();
        acks.save(a); audit.log(me.id(), "coaching", "오늘의 코칭 확인: " + in.day());
        return ackMap();
    }

    public static final Map<String, String> STATUS = Map.of("open", "진행 중", "ack", "상담사 확인", "done", "완료");

    /** 볼 수 있는 범위: 상담사는 본인, 팀장은 팀, QA·관리자는 전체. */
    private boolean visible(Accounts.Account me, CoachingEntity c) {
        if (me.id().equals(c.agentId) || me.id().equals(c.coachId)) return true;
        var f = accounts.features(me);
        if (f.contains("allqa") || f.contains("users")) return true;
        if ("lead".equals(me.role())) return accounts.byId(c.agentId).map(a -> a.team().equals(me.team())).orElse(false);
        return false;
    }

    private boolean canCoach(Accounts.Account me, String agentId) {
        if (!accounts.features(me).contains("coach")) return false;
        if ("lead".equals(me.role())) return accounts.byId(agentId).map(a -> a.team().equals(me.team())).orElse(false);
        return true;
    }

    public Map<String, Object> view(CoachingEntity c) {
        Map<String, Object> m = new LinkedHashMap<>();
        var ag = accounts.byId(c.agentId).orElse(null); var co = accounts.byId(c.coachId).orElse(null);
        m.put("id", c.id); m.put("agentId", c.agentId); m.put("agentName", ag == null ? c.agentId : ag.name()); m.put("team", ag == null ? "" : ag.team());
        m.put("coachId", c.coachId); m.put("coachName", co == null ? c.coachId : co.name());
        m.put("callId", c.callId); m.put("itemId", c.itemId);
        m.put("itemName", c.itemId == null ? null : qa.rubricFor(c.agentId).items().stream().filter(i -> i.id().equals(c.itemId)).map(i -> i.n()).findFirst().orElse(c.itemId));
        m.put("title", c.title); m.put("note", c.note); m.put("due", c.due); m.put("status", c.status); m.put("statusName", STATUS.get(c.status));
        m.put("agentComment", c.agentComment); m.put("result", c.result); m.put("createdAt", c.createdAt); m.put("ackAt", c.ackAt); m.put("doneAt", c.doneAt);
        return m;
    }

    public List<Map<String, Object>> list(String agentId, String status) {
        var me = accounts.me();
        return repo.findAllByOrderByIdDesc().stream().filter(c -> visible(me, c))
                .filter(c -> agentId == null || agentId.isBlank() || agentId.equals(c.agentId))
                .filter(c -> status == null || status.isBlank() || status.equals(c.status)).map(this::view).toList();
    }

    public record CreateInput(String agentId, String callId, String itemId, String title, String note, String due) {}

    @Transactional
    public Map<String, Object> create(CreateInput in) {
        var me = accounts.me();
        var ag = accounts.byId(in.agentId()).orElseThrow(() -> ApiException.notFound("상담사 " + in.agentId()));
        if (!canCoach(me, ag.id())) throw ApiException.forbidden();
        if (in.title() == null || in.title().isBlank()) throw ApiException.bad("코칭 제목을 입력하세요");
        if (in.due() != null && !in.due().isBlank() && !in.due().matches("\\d{4}-\\d{2}-\\d{2}")) throw ApiException.bad("기한은 YYYY-MM-DD 형식입니다");
        CoachingEntity c = new CoachingEntity();
        c.agentId = ag.id(); c.coachId = me.id(); c.callId = blank(in.callId()); c.itemId = blank(in.itemId()); c.title = cut(in.title(), 100); c.note = cut(in.note(), 2000);
        c.due = blank(in.due()); c.status = "open"; c.createdAt = Instant.now();
        repo.save(c);
        audit.log(me.id(), "coaching", "코칭 등록: " + ag.name() + " · " + c.title);
        return view(c);
    }

    public record AckInput(String comment) {}

    @Transactional
    public Map<String, Object> ack(long id, AckInput in) {
        var me = accounts.me(); CoachingEntity c = get(id);
        if (!me.id().equals(c.agentId)) throw ApiException.forbidden();
        if (!"open".equals(c.status)) throw ApiException.bad("진행 중인 코칭만 확인할 수 있습니다");
        c.status = "ack"; c.ackAt = Instant.now(); c.agentComment = cut(in == null ? null : in.comment(), 1000); repo.save(c);
        audit.log(me.id(), "coaching", "코칭 확인: #" + id);
        return view(c);
    }

    public record DoneInput(String result) {}

    @Transactional
    public Map<String, Object> done(long id, DoneInput in) {
        var me = accounts.me(); CoachingEntity c = get(id);
        if (!me.id().equals(c.coachId) && !canCoach(me, c.agentId)) throw ApiException.forbidden();
        c.status = "done"; c.doneAt = Instant.now(); c.result = cut(in == null ? null : in.result(), 1000); repo.save(c);
        audit.log(me.id(), "coaching", "코칭 완료: #" + id);
        return view(c);
    }

    private CoachingEntity get(long id) {
        CoachingEntity c = repo.findById(id).orElseThrow(() -> ApiException.notFound("코칭 #" + id));
        if (!visible(accounts.me(), c)) throw ApiException.forbidden();
        return c;
    }

    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }
    private static String cut(String s, int n) { if (s == null) return null; s = s.trim(); return s.length() > n ? s.substring(0, n) : s; }
}
