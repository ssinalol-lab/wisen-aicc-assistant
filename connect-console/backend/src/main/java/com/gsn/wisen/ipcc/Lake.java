package com.gsn.wisen.ipcc;

import java.net.URI;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeFormatterBuilder;
import java.time.temporal.ChronoField;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.athena.AthenaClient;
import software.amazon.awssdk.services.athena.model.*;

/**
 * Amazon Connect 분석 데이터 레이크를 Athena 로 읽는다. 표는 고칠 때마다 새 버전 행이 쌓이므로 항상 가장 높은 버전만 본다.
 * 데이터 레이크의 시각은 UTC 이고 여기서 한국 시간으로 바꾼다.
 */
final class Lake {
    private static final Logger log = LoggerFactory.getLogger(Lake.class);
    private static final DateTimeFormatter STAMP = new DateTimeFormatterBuilder().appendPattern("yyyy-MM-dd[ ]['T']HH:mm:ss").appendFraction(ChronoField.NANO_OF_SECOND, 0, 9, true).appendPattern("[' UTC']['Z']").toFormatter();
    record Row(Map<String, String> m) {
        String s(String k) { String v = m.get(k); return v == null || v.isBlank() ? null : v; }
        String id(String k) { return Wfm.tail(s(k)); }
        Double d(String k) { String v = s(k); return v == null ? null : Double.valueOf(v); }
        double n(String k) { Double v = d(k); return v == null ? 0 : v; }
        boolean b(String k) { return "true".equalsIgnoreCase(m.get(k)); }
        LocalDateTime t(String k) { String v = s(k); return v == null ? null : LocalDateTime.parse(v, STAMP).atOffset(ZoneOffset.UTC).atZoneSameInstant(SimSource.KST).toLocalDateTime(); }
    }
    private record Kept(long until, List<Row> rows) {}
    private final AthenaClient athena; private final CcProps.Wfm cfg; private final String instance; private final Map<String, Kept> cache = new ConcurrentHashMap<>();
    /** 표마다 마지막으로 읽은 결과: [행 수, 읽은 시각, 오류] */
    final Map<String, Object[]> seen = new ConcurrentHashMap<>();

    Lake(CcProps props) {
        cfg = props.wfm(); instance = props.connect().instanceId(); if (!name(cfg.database())) throw new IllegalStateException("CC_WFM_DATABASE 는 영문·숫자·밑줄만 쓸 수 있습니다."); if (!instance.matches("[A-Za-z0-9-]+")) throw new IllegalStateException("CC_CONNECT_INSTANCE_ID 를 확인해 주세요.");
        var b = AthenaClient.builder().region(Region.of(props.connect().region())); if (!cfg.athenaEndpoint().isBlank()) b.endpointOverride(URI.create(cfg.athenaEndpoint())); athena = b.build();
    }
    private static boolean name(String s) { return s.matches("[A-Za-z0-9_]+"); }
    void clear() { cache.clear(); }

    /** key 가 같은 행 가운데 order 가 가장 큰 것만 고른 뒤 where 를 적용한다. 지워진 행은 뺀다 */
    List<Row> latest(String table, String key, String order, boolean deletable, String where) {
        return run(table, "select * from (select t.*, row_number() over (partition by " + key + " order by " + order + ") rk from \"" + cfg.database() + "\".\"" + table + "\" t where t.instance_id like '%" + instance + "%') x where rk=1" + (deletable ? " and coalesce(is_deleted,false)=false" : "") + (where.isEmpty() ? "" : " and " + where));
    }
    /** 한국 날짜 범위를 UTC 시각 조건으로 */
    static String between(String col, LocalDate from, LocalDate to) { return col + ">=" + ts(from) + " and " + col + "<" + ts(to.plusDays(1)); }
    static String ts(LocalDate d) { return "timestamp '" + d.atStartOfDay(SimSource.KST).withZoneSameInstant(ZoneOffset.UTC).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")) + "'"; }

    private List<Row> run(String table, String sql) {
        Kept k = cache.get(sql); if (k != null && k.until > System.currentTimeMillis()) return k.rows;
        try {
            String id = athena.startQueryExecution(b -> { b.queryString(sql).queryExecutionContext(c -> c.database(cfg.database())).workGroup(cfg.workgroup()); if (!cfg.output().isBlank()) b.resultConfiguration(r -> r.outputLocation(cfg.output())); }).queryExecutionId();
            long end = System.currentTimeMillis() + 60_000, nap = 150;
            while (true) {
                var s = athena.getQueryExecution(b -> b.queryExecutionId(id)).queryExecution().status(); if (s.state() == QueryExecutionState.SUCCEEDED) break;
                if (s.state() == QueryExecutionState.FAILED || s.state() == QueryExecutionState.CANCELLED) throw new IllegalStateException(Objects.toString(s.stateChangeReason(), "조회 실패"));
                if (System.currentTimeMillis() > end) { athena.stopQueryExecution(b -> b.queryExecutionId(id)); throw new IllegalStateException("60초 안에 끝나지 않았습니다."); } Thread.sleep(nap); nap = Math.min(1000, nap * 2);
            }
            List<Row> out = new ArrayList<>(); List<String> cols = null; boolean head = true;
            for (var page : athena.getQueryResultsPaginator(b -> b.queryExecutionId(id))) { if (cols == null) cols = page.resultSet().resultSetMetadata().columnInfo().stream().map(ColumnInfo::name).toList();
                for (var r : page.resultSet().rows()) { if (head) { head = false; continue; } Map<String, String> m = new HashMap<>(); for (int i = 0; i < cols.size() && i < r.data().size(); i++) m.put(cols.get(i), r.data().get(i).varCharValue()); out.add(new Row(m)); } }
            cache.values().removeIf(x -> x.until < System.currentTimeMillis()); cache.put(sql, new Kept(System.currentTimeMillis() + cfg.cacheSec() * 1000L, out)); seen.put(table, new Object[]{out.size(), LocalDateTime.now(SimSource.KST).withNano(0), null}); return out;
        } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IllegalStateException(e); }
        catch (RuntimeException e) { log.warn("데이터 레이크 조회 실패 {}: {}", table, e.getMessage()); String m = Objects.toString(e.getMessage(), e.getClass().getSimpleName()); seen.put(table, new Object[]{null, LocalDateTime.now(SimSource.KST).withNano(0), m.length() > 300 ? m.substring(0, 300) : m}); throw new Unavailable("Amazon Connect 분석 데이터(" + table + ")를 읽지 못했습니다. 데이터 연결 화면에서 원인을 확인해 주세요."); }
    }
    /** 화면에 그대로 보여도 되는 연결 문제 */
    static final class Unavailable extends RuntimeException { Unavailable(String m) { super(m); } }
}
