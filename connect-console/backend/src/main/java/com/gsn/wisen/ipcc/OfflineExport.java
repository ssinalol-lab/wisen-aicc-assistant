package com.gsn.wisen.ipcc;

import java.io.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.zip.GZIPOutputStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

/** 서버 없이 여는 단독 HTML 데모용 데이터. --cc.export-offline=파일.json.gz 로 실행하면 파일을 만들고 끝난다. */
@Component
@ConditionalOnProperty("cc.export-offline")
class OfflineExport implements ApplicationRunner {
    private final String out; private final int months; private final Catalog cat; private final Directory dir; private final LiveService live; private final TelephonySource src; private final JdbcTemplate db; private final ObjectMapper om; private final ConfigurableApplicationContext ctx; private final OpsStore ops; private final Wfm.Source wfm;
    OfflineExport(@Value("${cc.export-offline}") String out, @Value("${cc.export-months:2}") int months, Catalog cat, Directory dir, LiveService live, TelephonySource src, JdbcTemplate db, ObjectMapper om, ConfigurableApplicationContext ctx, OpsStore ops, Wfm.Source wfm) { this.ops = ops; this.wfm = wfm; this.out = out; this.months = months; this.cat = cat; this.dir = dir; this.live = live; this.src = src; this.db = db; this.om = om; this.ctx = ctx; }

    private static final class Cols extends LinkedHashMap<String, List<Integer>> { void add(String k, int v) { computeIfAbsent(k, x -> new ArrayList<>()).add(v); } }
    private static int code(List<String> dict, String v) { if (v == null) return -1; int i = dict.indexOf(v); if (i < 0) { dict.add(v); i = dict.size() - 1; } return i; }

    @Override public void run(ApplicationArguments args) throws Exception {
        LocalDate today = src.now().toLocalDate();
        LocalDate from = today.minusMonths(months).withDayOfMonth(1); List<String> days = new ArrayList<>(); Map<String, List<String>> dict = new LinkedHashMap<>();
        for (String k : List.of("method", "outcome", "dnis", "stage", "ctype", "end", "issue", "state")) dict.put(k, new ArrayList<>());
        List<String> qid = List.copyOf(dir.queues().keySet()), aid = List.copyOf(dir.agents().keySet()); Cols c = new Cols(), t = new Cols(), n = new Cols();
        Map<String, Integer> last = new HashMap<>(), at = new HashMap<>(); DaySimulator sim = null; int row = 0;
        for (LocalDate d = from; !d.isAfter(today); d = d.plusDays(1)) {
            if (!DaySimulator.workday(d)) continue; sim = new DaySimulator(d); int di = days.size(); days.add(d.toString());
            for (var k : sim.calls) {
                var x = sim.contact(k); int abs = (int) (d.toEpochDay() * 1440 + k.start / 60), prev = -1;
                if (x.offered()) { Integer p = at.put(x.customerKey(), abs), r = last.put(x.customerKey(), row); if (p != null && abs - p < 43200) { prev = abs - p; c.get("gn").set(r, prev); } }
                c.add("d", di); c.add("s", k.start); c.add("m", code(dict.get("method"), x.method())); c.add("o", code(dict.get("outcome"), x.outcome())); c.add("dn", code(dict.get("dnis"), x.dnis())); c.add("st", code(dict.get("stage"), x.ivrStage()));
                c.add("q", x.queueId() == null ? -1 : qid.indexOf(x.queueId())); c.add("a", x.agentId() == null ? -1 : aid.indexOf(x.agentId())); c.add("ct", code(dict.get("ctype"), x.ctype())); c.add("cu", k.cust);
                c.add("iv", x.ivrSec()); c.add("w", x.queueSec()); c.add("tk", x.talkSec()); c.add("hd", x.holdSec()); c.add("ac", x.acwSec()); c.add("gp", prev); c.add("gn", -1);
                c.add("ql", x.quality() == null ? -1 : (int) Math.round(x.quality() * 100)); c.add("is", code(dict.get("issue"), x.qualityIssue())); c.add("en", code(dict.get("end"), x.endReason()));
                c.add("fl", (x.transferred() ? 1 : 0) | (x.cbRequest() ? 2 : 0) | (x.aiSummary() ? 4 : 0) | (x.aiRisk() ? 8 : 0) | (x.aiNegative() ? 16 : 0) | (x.extra().csatSent() ? 32 : 0)); row++;
                var e = x.extra(); c.add("xt", e.xferTo() == null ? -1 : e.xferTo().equals("EXT") ? 99 : qid.indexOf(e.xferTo())); c.add("lt", e.latency() == null ? -1 : e.latency()); c.add("jt", e.jitter() == null ? 0 : e.jitter()); c.add("ls", e.loss() == null ? 0 : (int) Math.round(e.loss() * 100)); c.add("cs", e.csat() == null ? 0 : e.csat()); c.add("tw", e.txtWait()); c.add("tx", e.txtSec());
                if (d.equals(today)) { n.add("enq", k.enq); n.add("asg", k.assign); n.add("hup", k.hangup); n.add("done", k.done); }
            }
            if (!d.equals(today)) ContactStore.split(sim.spansUntil(86400)).forEach((k, v) -> { t.add("d", di); t.add("mi", (int) k.get(1)); t.add("a", aid.indexOf((String) k.get(2))); t.add("s", code(dict.get("state"), (String) k.get(3))); t.add("v", v); });
        }
        // 오늘 하루의 알림을 끝까지 미리 계산해 둔다. 화면은 시각에 맞춰 꺼내 보여준다
        AlarmEngine eng = new AlarmEngine(); List<Map<String, Object>> alarms = new ArrayList<>(); Map<AlarmEngine.Alarm, Map<String, Object>> seen = new IdentityHashMap<>(); var rules = live.rules();
        for (int s = 8 * 3600 + 2700; s < 18 * 3600; s += 10) for (var ch : eng.evaluate(rules, sim.snapshot(s), sim.recentSl(s, 30), sim.recentQuality(s), live.lines(), dir.queues(), dir.agents())) {
            var a = ch.alarm(); int sec = s;
            var m = seen.computeIfAbsent(a, k -> { Map<String, Object> x = new LinkedHashMap<>(); x.put("rule_id", a.rule.id()); x.put("rule_name", a.rule.name()); x.put("kind", a.rule.kind()); x.put("center_id", a.centerId); x.put("target_id", a.targetId); x.put("target", a.target); x.put("raised", sec); x.put("level", a.level); x.put("text", a.text); x.put("channels", a.rule.channels()); alarms.add(x); return x; });
            if (ch.type().equals("UPGRADE")) { m.put("crit", sec); m.put("critText", a.text); } if (ch.type().equals("CLEAR")) m.put("cleared", sec);
        }
        List<Object> aux = new ArrayList<>(); for (var x : sim.spans) aux.add(List.of(x.agent(), x.state(), x.from(), x.to()));
        Map<String, Object> o = new LinkedHashMap<>(); o.put("days", days); o.put("today", today.toString()); o.put("dict", dict); o.put("queues", dir.queues().values()); o.put("centers", dir.centers().values()); o.put("agents", dir.agents().values());
        o.put("accounts", db.query("select id,name,title,center_id,perms from cc_account order by sort_no", (r, i) -> { Map<String, Object> m = new LinkedHashMap<>(); m.put("id", r.getString(1)); m.put("name", r.getString(2)); m.put("title", r.getString(3)); m.put("centerId", r.getString(4)); m.put("perms", r.getString(5).split(",")); return m; }));
        o.put("skills", DaySimulator.skillIds()); o.put("rules", Rows.list(db, "select * from cc_alarm_rule order by id")); o.put("catalog", cat.json); o.put("contacts", c); o.put("todayTimes", n); o.put("agentTime", t); o.put("aux", aux); o.put("alarms", alarms); o.put("trunkLines", live.lines()); o.put("opsSchema", ops.schema()); Map<String, Object> docs = new LinkedHashMap<>(); for (String k : ops.kinds()) docs.put(k, ops.list(k, null)); o.put("ops", docs);
        try (var in = new org.springframework.core.io.ClassPathResource("talks.json").getInputStream()) { o.put("talks", om.readTree(in)); }
        if (wfm instanceof SimWfm w) o.put("wfm", w.export());
        ops.legacy(); Cols g = new Cols(); List<String> gd = new ArrayList<>(); db.query("select * from cc_legacy order by ymd", r -> { String y = r.getDate(1).toString(); if (gd.isEmpty() || !gd.getLast().equals(y)) gd.add(y); g.add("d", gd.size() - 1); g.add("q", List.of(OpsStore.OLD).indexOf(r.getString(2))); for (int i = 3; i <= 8; i++) g.add("" + (i - 3), (int) r.getLong(i)); }); o.put("legacy", Map.of("days", gd, "queues", OpsStore.OLD, "cols", g));
        try (OutputStream s = new GZIPOutputStream(Files.newOutputStream(Path.of(out)))) { om.writeValue(s, o); }
        System.out.println("내보냄: " + row + "건, " + Files.size(Path.of(out)) / 1024 + "KB"); new Thread(() -> System.exit(org.springframework.boot.SpringApplication.exit(ctx))).start();
    }
}
