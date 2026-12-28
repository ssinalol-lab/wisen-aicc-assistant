package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.*;
import com.gsn.wisen.ipcc.Model.Queue;
import java.sql.Date;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.*;
import java.time.temporal.IsoFields;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 상담 기록과 상담사 상태 시간을 통계 DB에 넣는다. 같은 기록이 여러 번 와도 한 번만 남는다. */
@Component
public class ContactStore {
    private static final String COLS = "contact_id,ymd,tmin,initiated_at,method,outcome,dnis,ivr_stage,queue_id,agent_id,center_id,team,ctype,customer_key,customer_disp,"
        + "ivr_sec,queue_sec,talk_sec,hold_sec,acw_sec,transferred,cb_request,gap_prev_min,gap_next_min,quality,quality_issue,ai_summary,ai_risk,ai_negative,end_reason,updated_at,xfer_to,xfer_center,latency_ms,jitter_ms,loss_pct,csat_sent,csat,txt_wait,txt_sec";
    private static final String INSERT = "insert into cc_contact(" + COLS + ") values(" + "?,".repeat(39) + "?)";
    private final JdbcTemplate db; private final Directory dir;

    public ContactStore(JdbcTemplate db, Directory dir) { this.db = db; this.dir = dir; }

    public void ensureDates(LocalDate from, LocalDate to) {
        Set<LocalDate> have = new HashSet<>(db.query("select ymd from cc_date where ymd between ? and ?", (r, i) -> r.getDate(1).toLocalDate(), Date.valueOf(from), Date.valueOf(to)));
        List<Object[]> rows = new ArrayList<>();
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) if (!have.contains(d))
            rows.add(new Object[]{Date.valueOf(d), "" + d.getYear(), d.getYear() + "-Q" + d.get(IsoFields.QUARTER_OF_YEAR), d.toString().substring(0, 7), d.minusDays(d.getDayOfWeek().getValue() - 1).toString(), d.getDayOfWeek().getValue()});
        for (Object[] r : rows) try { db.update("insert into cc_date values(?,?,?,?,?,?)", r); } catch (DuplicateKeyException ignored) { /* 다른 서버가 먼저 넣음 */ }
    }

    /** 이력 한꺼번에 넣기. gaps 는 [직전, 다음] 분 (없으면 null) */
    @Transactional
    public void bulk(List<Contact> cs, Map<String, Integer[]> gaps) {
        db.batchUpdate(INSERT, cs, 2000, (ps, c) -> { Integer[] g = gaps.getOrDefault(c.id(), new Integer[2]); bind(ps, c, g[0], g[1]); });
    }

    /** 실시간 적재: 새 기록은 넣고, 더 최신 갱신이면 덮어쓰고, 늦게 온 옛 갱신은 버린다 */
    @Transactional
    public boolean upsert(Contact c) {
        List<Timestamp> old = db.query("select updated_at from cc_contact where contact_id=?", (r, i) -> r.getTimestamp(1), c.id());
        if (!old.isEmpty()) {
            if (!c.updatedAt().isAfter(old.getFirst().toLocalDateTime())) return false;
            db.update("delete from cc_contact where contact_id=?", c.id());
        }
        ensureDates(c.initiatedAt().toLocalDate(), c.initiatedAt().toLocalDate());
        Integer prev = null, next = null;
        if (c.offered() && c.customerKey() != null) {
            Timestamp t = Timestamp.valueOf(c.initiatedAt());
            var p = near("select contact_id, initiated_at from cc_contact where customer_key=? and initiated_at<? and initiated_at>=? and method='INBOUND' and outcome in('ANSWERED','QUEUE_ABANDON') order by initiated_at desc fetch first 1 rows only", c.customerKey(), t, Timestamp.valueOf(c.initiatedAt().minusDays(30)));
            var x = near("select contact_id, initiated_at from cc_contact where customer_key=? and initiated_at>? and initiated_at<=? and method='INBOUND' and outcome in('ANSWERED','QUEUE_ABANDON') order by initiated_at fetch first 1 rows only", c.customerKey(), t, Timestamp.valueOf(c.initiatedAt().plusDays(30)));
            if (p != null) { prev = minutes(p.getValue(), c.initiatedAt()); db.update("update cc_contact set gap_next_min=? where contact_id=?", prev, p.getKey()); }
            if (x != null) { next = minutes(c.initiatedAt(), x.getValue()); db.update("update cc_contact set gap_prev_min=? where contact_id=?", next, x.getKey()); }
        }
        Integer a = prev, b = next;
        db.update(INSERT, ps -> bind(ps, c, a, b));
        return true;
    }
    static int minutes(LocalDateTime a, LocalDateTime b) { return (int) Duration.between(a, b).toMinutes(); }
    private Map.Entry<String, LocalDateTime> near(String sql, Object... args) {
        List<Map.Entry<String, LocalDateTime>> l = db.query(sql, (r, i) -> Map.entry(r.getString(1), r.getTimestamp(2).toLocalDateTime()), args);
        return l.isEmpty() ? null : l.getFirst();
    }

    private void bind(PreparedStatement ps, Contact c, Integer prev, Integer next) throws SQLException {
        Agent a = c.agentId() == null ? null : dir.agents().get(c.agentId());
        Queue q = c.queueId() == null ? null : dir.queues().get(c.queueId());
        // 센터 구분: 응답한 통화는 상담사 소속, 연결 전에 끝난 통화는 상담그룹(없으면 대표번호) 소속
        String center = a != null ? a.centerId() : q != null ? q.centerId()
            : c.dnis() == null ? null : dir.queues().values().stream().filter(x -> c.dnis().equals(x.dnis())).map(Queue::centerId).findFirst().orElse(null);
        Extra x = c.extra(); Queue to = x.xferTo() == null ? null : dir.queues().get(x.xferTo());
        Object[] v = {c.id(), Date.valueOf(c.initiatedAt().toLocalDate()), c.initiatedAt().getHour() * 60 + c.initiatedAt().getMinute(), Timestamp.valueOf(c.initiatedAt()), c.method(), c.outcome(),
            c.dnis(), c.ivrStage(), c.queueId(), c.agentId(), center, a == null ? null : a.team(), c.ctype(), c.customerKey(), c.customerDisp(), c.ivrSec(), c.queueSec(), c.talkSec(), c.holdSec(), c.acwSec(),
            c.transferred(), c.cbRequest(), prev, next, c.quality(), c.qualityIssue(), c.aiSummary(), c.aiRisk(), c.aiNegative(), c.endReason(), Timestamp.valueOf(c.updatedAt()),
            x.xferTo(), x.xferTo() == null ? null : to == null ? "EXT" : to.centerId(), x.latency(), x.jitter(), x.loss(), x.csatSent(), x.csat(), x.txtWait(), x.txtSec()};
        for (int i = 0; i < v.length; i++) if (v[i] == null) ps.setNull(i + 1, i == 22 || i == 23 || i == 33 || i == 34 || i == 37 ? Types.INTEGER : i == 24 || i == 35 ? Types.NUMERIC : Types.VARCHAR); else ps.setObject(i + 1, v[i]);
    }

    /** 상태 구간을 30분 단위 시간으로 바꿔 그날 값을 통째로 다시 쓴다 */
    @Transactional
    public void replaceAgentTime(LocalDate day, Collection<Span> spans) {
        db.update("delete from cc_agent_time where ymd=?", Date.valueOf(day));
        writeAgentTime(split(spans));
    }
    public void writeAgentTime(Map<List<Object>, Integer> sec) {
        db.batchUpdate("insert into cc_agent_time values(?,?,?,?,?,?,?)", sec.entrySet(), 2000, (ps, e) -> {
            Agent a = dir.agents().get((String) e.getKey().get(2));
            ps.setDate(1, Date.valueOf((LocalDate) e.getKey().get(0))); ps.setInt(2, (int) e.getKey().get(1)); ps.setString(3, (String) e.getKey().get(2));
            ps.setString(4, a == null ? null : a.centerId()); ps.setString(5, a == null ? null : a.team()); ps.setString(6, (String) e.getKey().get(3)); ps.setInt(7, e.getValue()); });
    }
    static Map<List<Object>, Integer> split(Collection<Span> spans) {
        Map<List<Object>, Integer> out = new LinkedHashMap<>();
        for (Span s : spans) for (LocalDateTime t = s.from(); t.isBefore(s.to()); ) {
            LocalDateTime end = t.toLocalDate().atTime(t.getHour(), t.getMinute() / 30 * 30).plusMinutes(30); if (end.isAfter(s.to())) end = s.to();
            out.merge(List.of(t.toLocalDate(), t.getHour() * 60 + t.getMinute() / 30 * 30, s.agentId(), s.state()), (int) Duration.between(t, end).toSeconds(), Integer::sum); t = end;
        }
        return out;
    }
    /** 실연동: 수집 주기마다 지난 구간을 더한다 */
    @Transactional
    public void addAgentTime(Collection<Span> spans) {
        Map<List<Object>, Integer> fresh = new LinkedHashMap<>();
        split(spans).forEach((k, v) -> { if (db.update("update cc_agent_time set seconds=seconds+? where ymd=? and tmin=? and agent_id=? and state=?", v, Date.valueOf((LocalDate) k.get(0)), k.get(1), k.get(2), k.get(3)) == 0) fresh.put(k, v); });
        if (!fresh.isEmpty()) writeAgentTime(fresh);
    }
}
