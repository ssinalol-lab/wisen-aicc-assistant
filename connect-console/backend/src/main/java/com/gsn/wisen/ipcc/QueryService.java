package com.gsn.wisen.ipcc;

import java.sql.Date;
import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/** 항목(묶음)과 지표를 골라 통계를 낸다. 화면의 모든 숫자와 보고서가 이 서비스 하나를 거친다. */
@Service
public class QueryService {
    /** compare: null | prev(직전 같은 길이) | year(작년 같은 기간) */
    public record Query(LocalDate from, LocalDate to, List<String> dims, List<String> metrics, Map<String, List<String>> filters,
                        Integer minuteFrom, Integer minuteTo, Integer slSec, Integer reHours, String compare) {}
    public record Row(List<String> keys, List<String> labels, Double[] values) {}
    public record Result(List<String> dims, List<String> metrics, List<Row> rows, Double[] totals, List<Row> prevRows, Double[] prevTotals, LocalDate prevFrom, LocalDate prevTo, boolean truncated) {}

    private static final int MAX_ROWS = 20000;
    private static final Map<String, String> CONTACT_DIM = Map.ofEntries(
        Map.entry("year", "d.yr"), Map.entry("quarter", "d.qtr"), Map.entry("month", "d.mon"), Map.entry("week", "d.week"), Map.entry("day", "f.ymd"), Map.entry("dow", "d.dow"),
        Map.entry("hour", "f.tmin/60"), Map.entry("min30", "f.tmin/30*30"), Map.entry("min15", "f.tmin/15*15"), Map.entry("min1", "f.tmin"),
        Map.entry("center", "f.center_id"), Map.entry("team", "f.team"), Map.entry("agent", "f.agent_id"), Map.entry("queue", "f.queue_id"), Map.entry("dnis", "f.dnis"), Map.entry("method", "f.method"),
        Map.entry("channel", "case when f.method in('CHAT','MAIL') then f.method else 'VOICE' end"), Map.entry("xferTo", "f.xfer_to"), Map.entry("xferCenter", "f.xfer_center"), Map.entry("ctype", "f.ctype"), Map.entry("outcome", "f.outcome"), Map.entry("ivrStage", "f.ivr_stage"),
        Map.entry("waitBand", "case when f.method<>'INBOUND' or f.outcome not in('ANSWERED','QUEUE_ABANDON') then null when f.queue_sec<=10 then 0 when f.queue_sec<=20 then 1 when f.queue_sec<=30 then 2 when f.queue_sec<=60 then 3 when f.queue_sec<=120 then 4 else 5 end"));
    private static final String TEXT = "f.method in('CHAT','MAIL')", HANDLED = "f.outcome in('ANSWERED','CONNECTED')", OFFERED = "f.method='INBOUND' and f.outcome in('ANSWERED','QUEUE_ABANDON')";

    private final JdbcTemplate db; private final Catalog cat; private final Directory dir;
    public QueryService(JdbcTemplate db, Catalog cat, Directory dir) { this.db = db; this.cat = cat; this.dir = dir; }

    private static String cnt(String cond) { return "sum(case when " + cond + " then 1 else 0 end)"; }
    private static String sum(String col, String cond) { return "sum(case when " + cond + " then " + col + " else 0 end)"; }
    private static String measure(String key, int sl, int re) {
        return switch (key) {
            case "ivrIn" -> cnt("f.method='INBOUND'"); case "selfDone" -> cnt("f.outcome='SELF'"); case "ivrAbd" -> cnt("f.outcome='IVR_ABANDON'");
            case "offered" -> cnt(OFFERED); case "answered" -> cnt("f.outcome='ANSWERED'"); case "abandoned" -> cnt("f.outcome='QUEUE_ABANDON'");
            case "ansInSl" -> cnt("f.outcome='ANSWERED' and f.queue_sec<=" + sl); case "abdOverSl" -> cnt("f.outcome='QUEUE_ABANDON' and f.queue_sec>" + sl);
            case "waitAns" -> sum("f.queue_sec", "f.outcome='ANSWERED'"); case "waitAll" -> sum("f.queue_sec", OFFERED); case "waitMax" -> "max(case when " + OFFERED + " then f.queue_sec else 0 end)";
            case "talk" -> "sum(f.talk_sec)"; case "hold" -> "sum(f.hold_sec)"; case "acw" -> "sum(f.acw_sec)"; case "handled" -> cnt(HANDLED); case "transferred" -> cnt("f.transferred");
            case "reIn" -> cnt(OFFERED + " and f.gap_prev_min<=" + re * 60); case "repeated" -> cnt("f.outcome='ANSWERED' and f.gap_next_min<=" + re * 60);
            case "qualSum" -> "sum(coalesce(f.quality,0))"; case "qualCnt" -> "count(f.quality)"; case "qualLow" -> cnt("f.quality<3.5");
            case "obTry" -> cnt("f.method='OUTBOUND'"); case "obConn" -> cnt("f.method='OUTBOUND' and f.outcome='CONNECTED'");
            case "cbReq" -> cnt("f.cb_request"); case "cbTry" -> cnt("f.method='CALLBACK'"); case "cbDone" -> cnt("f.method='CALLBACK' and f.outcome='CONNECTED'");
            case "aiSum" -> cnt("f.ai_summary"); case "aiRisk" -> cnt("f.ai_risk"); case "aiNeg" -> cnt("f.ai_negative");
            case "allIn" -> cnt("f.method='INBOUND' or " + TEXT); case "allDone" -> cnt("f.outcome in('ANSWERED','CONNECTED','DONE')"); case "txtIn" -> cnt(TEXT); case "txtDone" -> cnt("f.outcome='DONE'"); case "txtWait" -> sum("f.txt_wait", "f.outcome='DONE'"); case "txtSec" -> "sum(f.txt_sec)";
            case "latSum" -> "sum(coalesce(f.latency_ms,0))"; case "jitSum" -> "sum(coalesce(f.jitter_ms,0))"; case "lossSum" -> "sum(coalesce(f.loss_pct,0))"; case "netCnt" -> "count(f.latency_ms)";
            case "csatSent" -> cnt("f.csat_sent"); case "csatCnt" -> "count(f.csat)"; case "csatSum" -> "sum(coalesce(f.csat,0))"; case "csatHigh" -> cnt("f.csat>=4"); case "csatLow" -> cnt("f.csat<=2");
            case "login" -> sum("f.seconds", "f.state='LOGIN'"); case "aux" -> sum("f.seconds", "f.state<>'LOGIN'");
            case "stBreak" -> sum("f.seconds", "f.state='BREAK'"); case "stMeal" -> sum("f.seconds", "f.state='MEAL'"); case "stTrain" -> sum("f.seconds", "f.state='TRAINING'");
            case "stAway" -> sum("f.seconds", "f.state in('AWAY','MISSED')"); case "stWork" -> sum("f.seconds", "f.state='WORK'");
            default -> throw new IllegalArgumentException("모르는 측정값: " + key);
        };
    }

    public Result run(Query q) {
        if (q.from() == null || q.to() == null || q.to().isBefore(q.from())) throw new IllegalArgumentException("조회 기간을 확인해 주세요.");
        List<String> dims = q.dims() == null ? List.of() : q.dims();
        if (dims.size() > 4) throw new IllegalArgumentException("묶음 항목은 4개까지 고를 수 있습니다.");
        if (q.metrics() == null || q.metrics().isEmpty()) throw new IllegalArgumentException("지표를 하나 이상 골라 주세요.");
        for (String d : dims) if (!cat.dims.containsKey(d)) throw new IllegalArgumentException("모르는 항목: " + d);
        for (String m : q.metrics()) if (!cat.metrics.containsKey(m)) throw new IllegalArgumentException("모르는 지표: " + m);
        Map<String, List<String>> filters = q.filters() == null ? Map.of() : q.filters();
        for (String d : filters.keySet()) if (!cat.dims.containsKey(d)) throw new IllegalArgumentException("모르는 필터: " + d);

        Part cur = part(q, q.from(), q.to(), dims, filters), before = null; LocalDate pf = null, pt = null;
        if ("prev".equals(q.compare())) { long n = q.to().toEpochDay() - q.from().toEpochDay() + 1; pf = q.from().minusDays(n); pt = q.from().minusDays(1); }
        else if ("year".equals(q.compare())) { pf = q.from().minusYears(1); pt = q.to().minusYears(1); }
        if (pf != null) before = part(q, pf, pt, dims, filters);
        List<Row> rows = cur.rows();
        boolean cut = rows.size() > MAX_ROWS;
        return new Result(dims, q.metrics(), cut ? rows.subList(0, MAX_ROWS) : rows, cur.totals(), before == null ? null : before.rows(), before == null ? null : before.totals(), pf, pt, cut);
    }
    private record Part(List<Row> rows, Double[] totals) {}

    private Part part(Query q, LocalDate from, LocalDate to, List<String> dims, Map<String, List<String>> filters) {
        int sl = Math.clamp(q.slSec() == null ? 30 : q.slSec(), 1, 3600), re = Math.clamp(q.reHours() == null ? 24 : q.reHours(), 1, 720);
        Set<String> need = new LinkedHashSet<>();
        for (String k : q.metrics()) { var m = cat.metrics.get(k); for (String b : m.num()) need.add(b.replace("-", "")); for (String b : m.den()) need.add(b.replace("-", "")); }
        List<String> state = need.stream().filter(cat.stateMeasures::contains).toList(), contact = need.stream().filter(x -> !cat.stateMeasures.contains(x)).toList();
        // 상담사 상태 시간은 상담그룹·상담유형 같은 통화 항목으로 나눌 수 없다
        boolean stateOk = !state.isEmpty() && dims.stream().allMatch(d -> cat.dims.get(d).state()) && filters.entrySet().stream().allMatch(e -> e.getValue().isEmpty() || cat.dims.get(e.getKey()).state());
        Map<List<String>, Map<String, Double>> acc = new HashMap<>();
        if (!contact.isEmpty()) load(acc, "cc_contact", q, from, to, dims, filters, contact, sl, re);
        if (stateOk) load(acc, "cc_agent_time", q, from, to, dims, filters, state, sl, re);
        // 전체 합계는 묶은 결과를 다시 더해 얻는다. 묶음에서 상태 시간을 뺀 경우만 따로 조회한다
        Map<String, Double> all = new HashMap<>(); boolean stateTotal = stateOk;
        for (var m : acc.values()) m.forEach((k, v) -> all.merge(k, v, cat.maxMeasure(k) ? Double::max : Double::sum));
        if (!state.isEmpty() && !stateOk && filters.entrySet().stream().allMatch(e -> e.getValue().isEmpty() || cat.dims.get(e.getKey()).state())) {
            Map<List<String>, Map<String, Double>> one = new HashMap<>(); load(one, "cc_agent_time", q, from, to, List.of(), filters, state, sl, re); one.values().forEach(all::putAll); stateTotal = true;
        }
        Double[] totals = new Double[q.metrics().size()]; for (int i = 0; i < totals.length; i++) totals[i] = value(cat.metrics.get(q.metrics().get(i)), all, stateTotal);
        List<Row> out = new ArrayList<>(acc.size());
        for (var e : acc.entrySet()) {
            Double[] v = new Double[q.metrics().size()];
            for (int i = 0; i < v.length; i++) v[i] = value(cat.metrics.get(q.metrics().get(i)), e.getValue(), stateOk);
            if (dims.isEmpty() || Arrays.stream(v).anyMatch(x -> x != null && x != 0)) out.add(new Row(e.getKey(), labels(dims, e.getKey()), v));
        }
        out.sort(order(dims)); return new Part(out, totals);
    }
    private void load(Map<List<String>, Map<String, Double>> acc, String table, Query q, LocalDate from, LocalDate to, List<String> dims, Map<String, List<String>> filters, List<String> measures, int sl, int re) {
        List<Object> args = new ArrayList<>(List.of(Date.valueOf(from), Date.valueOf(to)));
        StringBuilder where = new StringBuilder(" where f.ymd between ? and ?");
        if (q.minuteFrom() != null) { where.append(" and f.tmin>=?"); args.add(q.minuteFrom()); }
        if (q.minuteTo() != null) { where.append(" and f.tmin<?"); args.add(q.minuteTo()); }
        for (var e : filters.entrySet()) {
            if (e.getValue().isEmpty()) continue;
            String col = CONTACT_DIM.get(e.getKey()); boolean none = e.getValue().contains("(없음)"); List<String> vals = e.getValue().stream().filter(x -> !x.equals("(없음)")).toList();
            List<String> or = new ArrayList<>(); if (none) or.add(col + " is null");
            if (!vals.isEmpty()) { or.add("cast(" + col + " as varchar) in(" + vals.stream().map(x -> "?").collect(Collectors.joining(",")) + ")"); args.addAll(vals); }
            where.append(" and (").append(String.join(" or ", or)).append(")");
        }
        List<String> cols = dims.stream().map(CONTACT_DIM::get).toList(); StringBuilder keys = new StringBuilder(), group = new StringBuilder();
        for (int i = 0; i < cols.size(); i++) { keys.append(", cast(").append(cols.get(i)).append(" as varchar) k").append(i); group.append(i == 0 ? " group by k0" : ",k" + i); }
        String sql = "select " + java.util.stream.IntStream.range(0, cols.size()).mapToObj(i -> "k" + i + ",").collect(Collectors.joining()) + measures.stream().map(m -> measure(m, sl, re)).collect(Collectors.joining(","))
            + " from (select f.*" + keys + " from " + table + " f join cc_date d on d.ymd=f.ymd" + where + ") f" + group;
        db.query(sql, rs -> {
            List<String> key = new ArrayList<>(); for (int i = 0; i < cols.size(); i++) key.add(rs.getString(i + 1));
            Map<String, Double> m = acc.computeIfAbsent(key, k -> new HashMap<>());
            for (int i = 0; i < measures.size(); i++) m.put(measures.get(i), rs.getDouble(cols.size() + i + 1));
        }, args.toArray());
    }
    private Double value(Catalog.Metric m, Map<String, Double> b, boolean stateOk) {
        if (!stateOk) for (List<String> l : List.of(m.num(), m.den())) for (String x : l) if (cat.stateMeasures.contains(x.replace("-", ""))) return null;
        double n = add(m.num(), b); if (m.den().isEmpty()) return n * m.scale();
        double d = add(m.den(), b); return d <= 0 ? null : n / d * m.scale();
    }
    private static double add(List<String> keys, Map<String, Double> b) { double s = 0; for (String k : keys) s += k.startsWith("-") ? -b.getOrDefault(k.substring(1), 0d) : b.getOrDefault(k, 0d); return s; }

    private List<String> labels(List<String> dims, List<String> keys) { List<String> l = new ArrayList<>(); for (int i = 0; i < keys.size(); i++) l.add(label(dims.get(i), keys.get(i))); return l; }
    public String label(String dim, String k) {
        if (k == null) return cat.label(dim, null);
        return switch (dim) {
            case "center", "xferCenter" -> dir.centers().containsKey(k) ? dir.centers().get(k).name() : cat.label(dim, k); case "queue", "xferTo" -> dir.queues().containsKey(k) ? dir.queues().get(k).name() : cat.label(dim, k); case "agent" -> dir.agents().containsKey(k) ? dir.agents().get(k).name() : k;
            case "hour" -> "%02d시".formatted(Integer.parseInt(k)); case "min30", "min15", "min1" -> "%02d:%02d".formatted(Integer.parseInt(k) / 60, Integer.parseInt(k) % 60);
            case "quarter" -> k.replace("-Q", "년 ") + "분기"; case "year" -> k + "년"; case "week" -> k.substring(5).replace("-", "/") + " 주";
            default -> cat.label(dim, k); };
    }
    private static final Set<String> NUMERIC = Set.of("dow", "hour", "min30", "min15", "min1", "waitBand");
    private Comparator<Row> order(List<String> dims) {
        List<Map<String, Integer>> rank = dims.stream().map(d -> { Map<String, Integer> m = new HashMap<>(); int i = 0; for (String k : switch (d) { case "center", "xferCenter" -> dir.centers().keySet(); case "queue", "xferTo" -> dir.queues().keySet(); case "agent" -> dir.agents().keySet(); default -> Set.<String>of(); }) m.put(k, i++); return m; }).toList();
        return (a, b) -> {
            for (int i = 0; i < dims.size(); i++) {
                String x = a.keys().get(i), y = b.keys().get(i); if (Objects.equals(x, y)) continue; if (x == null) return 1; if (y == null) return -1;
                int c = NUMERIC.contains(dims.get(i)) ? Integer.compare(Integer.parseInt(x), Integer.parseInt(y)) : Integer.compare(rank.get(i).getOrDefault(x, 9999), rank.get(i).getOrDefault(y, 9999));
                if (c == 0) c = x.compareTo(y); if (c != 0) return c;
            }
            return 0; };
    }
}
