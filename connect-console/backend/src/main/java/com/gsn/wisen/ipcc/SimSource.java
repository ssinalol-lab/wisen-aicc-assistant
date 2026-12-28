package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.*;
import com.gsn.wisen.ipcc.Model.Queue;
import java.sql.Date;
import java.time.*;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 모의 콜센터. 첫 실행 때 지난 몇 달치 이력을 만들고, 오늘은 시계에 맞춰 상담 기록을 흘려 넣는다. */
@Component
@ConditionalOnProperty(name = "cc.source", havingValue = "sim", matchIfMissing = true)
public class SimSource implements TelephonySource {
    private static final Logger log = LoggerFactory.getLogger(SimSource.class);
    static final ZoneId KST = ZoneId.of("Asia/Seoul");
    private final JdbcTemplate db; private final Directory dir; private final ContactStore store; private final CcProps props;
    private final Map<Integer, Integer> lastCall = new HashMap<>();   // 고객 → 마지막 연결 요청 (2020년부터 지난 분)
    private final Map<Integer, String> lastId = new HashMap<>();
    private DaySimulator today; private int loaded; private LocalDateTime anchor, anchorReal, lastIngest, lastSnap; private boolean demoClock;

    public SimSource(JdbcTemplate db, Directory dir, ContactStore store, CcProps props) { this.db = db; this.dir = dir; this.store = store; this.props = props; }

    /** 평일 09:10~17:50 은 실제 시각, 그 밖에는 가장 가까운 지난 근무일의 시연 시각부터 흐르는 시계 */
    @Override public synchronized LocalDateTime now() {
        LocalDateTime real = LocalDateTime.now(KST); LocalTime t = real.toLocalTime();
        if (anchor == null && DaySimulator.workday(real.toLocalDate()) && !t.isBefore(LocalTime.of(9, 10)) && t.isBefore(LocalTime.of(17, 50))) { demoClock = false; return real; }
        if (anchor == null) {
            LocalDate d = real.toLocalDate(); if (t.isBefore(LocalTime.of(9, 10))) d = d.minusDays(1);
            while (!DaySimulator.workday(d)) d = d.minusDays(1);
            anchor = d.atTime(LocalTime.parse(props.sim().demoStart())); anchorReal = real;
        }
        demoClock = true;
        LocalDateTime now = anchor.plus(Duration.between(anchorReal, real));
        if (now.toLocalTime().isAfter(LocalTime.of(17, 50)) || now.toLocalDate().isAfter(anchor.toLocalDate())) { anchor = null; return now(); }
        return now;
    }

    @Override public void syncDirectory() {
        // 이미 있는 항목은 그대로 둔다. 운영 설정 화면에서 바꾼 이름·소속이 되돌아가지 않게
        dir.merge(DaySimulator.CENTERS.stream().filter(c -> !dir.centers().containsKey(c.id())).toList(), DaySimulator.QUEUES.stream().filter(q -> !dir.known("cc_queue", q.id())).toList(), DaySimulator.AGENTS.stream().filter(a -> !dir.known("cc_agent", a.id())).toList());
    }

    DaySimulator day() {
        LocalDate d = now().toLocalDate();
        if (today == null || !today.day.equals(d)) { today = new DaySimulator(d); loaded = -1; }
        return today;
    }

    /** 비어 있는 날을 채운다 (첫 실행이면 cc.sim.months 만큼) */
    private void history(LocalDate until) {
        LocalDate from = until.minusMonths(props.sim().months()).withDayOfMonth(1);
        Date last = db.queryForObject("select max(ymd) from cc_contact where contact_id like 'SIM-%'", Date.class);
        lastCall.clear(); lastId.clear();
        if (last != null) { from = last.toLocalDate();
            Map<String, Integer[]> seen = new HashMap<>();             // 재인입 판정이 이어지도록 직전 30일의 고객을 다시 익힌다
            for (LocalDate d = from.minusDays(30); d.isBefore(from); d = d.plusDays(1)) if (DaySimulator.workday(d)) for (var c : new DaySimulator(d).calls) gap(d, c, seen);
            db.update("delete from cc_contact where ymd>=? and contact_id like 'SIM-%'", last); }   // 마지막 날은 도중에 끊겼을 수 있어 다시 만든다
        if (!from.isBefore(until)) return;
        boolean h2 = Boolean.TRUE.equals(db.execute((java.sql.Connection c) -> c.getMetaData().getURL().startsWith("jdbc:h2")));
        if (h2) db.execute("SET RETENTION_TIME 0");                  // 한꺼번에 넣는 동안 시연용 파일 DB가 커지지 않게
        long t0 = System.currentTimeMillis(); int total = 0; store.ensureDates(from, until.plusDays(370));
        List<Contact> buf = new ArrayList<>(); Map<String, Integer[]> gaps = new HashMap<>(); List<Span> spans = new ArrayList<>();
        for (LocalDate d = from; d.isBefore(until); d = d.plusDays(1)) {
            if (!DaySimulator.workday(d)) continue;
            DaySimulator s = new DaySimulator(d);
            for (var c : s.calls) { gap(d, c, gaps); buf.add(s.contact(c)); }
            store.replaceAgentTime(d, s.spansUntil(86400)); total += s.calls.size();
            if (buf.size() > 60000) { flush(buf, gaps); }
        }
        flush(buf, gaps);
        if (h2) { db.execute("CHECKPOINT SYNC"); db.execute("SET RETENTION_TIME 45000"); }
        log.info("모의 상담 기록 {}건 생성 ({}~{}, {}초)", total, from, until.minusDays(1), (System.currentTimeMillis() - t0) / 1000);
    }
    private void gap(LocalDate d, DaySimulator.Call c, Map<String, Integer[]> gaps) {
        if (c.enq < 0) return;
        int min = (int) ((d.toEpochDay() - 18262) * 1440 + c.start / 60); Integer p = lastCall.put(c.cust, min); String pid = lastId.put(c.cust, c.id);
        if (p != null && min - p < 43200) { gaps.computeIfAbsent(c.id, k -> new Integer[2])[0] = min - p; Integer[] g = gaps.get(pid); if (g == null) gaps.put(pid, g = new Integer[2]); g[1] = min - p; }
    }
    private void flush(List<Contact> buf, Map<String, Integer[]> gaps) {
        store.bulk(buf, gaps); Set<String> ids = new HashSet<>(); buf.forEach(c -> ids.add(c.id()));
        // 이미 저장한 앞 묶음의 "다음 재인입"을 고친다
        List<Object[]> late = new ArrayList<>(); gaps.forEach((id, g) -> { if (!ids.contains(id) && g[1] != null) late.add(new Object[]{g[1], id}); });
        db.batchUpdate("update cc_contact set gap_next_min=? where contact_id=?", late); buf.clear(); gaps.clear();
    }

    @Override public synchronized int ingest() {
        DaySimulator d = day(); int t = DaySimulator.sec(now()), added = 0;
        if (loaded < 0 || t < loaded) {                    // 처음이거나 시연 시계가 되돌아갔거나 날이 바뀜
            db.update("delete from cc_contact where ymd>=? and contact_id like 'SIM-%'", Date.valueOf(d.day)); history(d.day); store.ensureDates(d.day, d.day);
            List<Contact> done = new ArrayList<>(); Map<String, Integer[]> gaps = new HashMap<>();
            for (var c : d.calls) if (c.done <= t) { gap(d.day, c, gaps); done.add(d.contact(c)); }
            flush(done, gaps); added = done.size();
        } else for (var c : d.calls) if (c.done > loaded && c.done <= t && store.upsert(d.contact(c))) added++;
        if (loaded < 0 || t / 60 != loaded / 60) store.replaceAgentTime(d.day, d.spansUntil(t));
        loaded = t; lastIngest = now(); return added;
    }
    @Override public synchronized Snapshot snapshot() { Snapshot s = added(day().snapshot(DaySimulator.sec(now()))); lastSnap = s.at(); return s; }
    /** 운영 설정에서 새로 만든 상담그룹·상담사는 아직 통화가 없는 상태로 보인다 */
    private Snapshot added(Snapshot s) {
        var a = new ArrayList<>(s.agents()); var q = new ArrayList<>(s.queues()); dir.agents().keySet().stream().filter(id -> a.stream().noneMatch(x -> x.id().equals(id))).toList().forEach(id -> a.add(new AgentNow(id, "OFFLINE", null, null, null, null)));
        dir.queues().keySet().stream().filter(id -> q.stream().noneMatch(x -> x.id().equals(id))).toList().forEach(id -> q.add(new QueueNow(id, 0, 0, 0, 0, 0, 0, 0))); return new Snapshot(s.at(), a, q, s.concurrent());
    }
    @Override public synchronized Snapshot snapshotAt(LocalDateTime at) { return added(day().snapshot(DaySimulator.sec(at))); }
    @Override public synchronized Map<String, int[]> recentSl(LocalDateTime at, int slSec) { return day().recentSl(DaySimulator.sec(at), slSec); }
    @Override public synchronized Map<String, int[]> recentQuality(LocalDateTime at) { return day().recentQuality(DaySimulator.sec(at)); }
    @Override public Map<String, String[]> health(LocalDateTime at) { return DaySimulator.health(DaySimulator.sec(at)); }
    @Override public MonitorResult monitor(String contactId, String userId, String capability) {
        return new MonitorResult(true, true, "시연 모드라 실제 통화에 연결하지 않았습니다. Amazon Connect에 연결하면 관리자 소프트폰(CCP) 창에서 소리가 들립니다.", null);
    }
    @Override public Status status() { return new Status("모의 데이터", true, demoClock, lastSnap, lastIngest, null); }
}
