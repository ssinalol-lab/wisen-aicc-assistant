package com.gsn.wisen.ipcc;

import java.sql.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.regex.*;
import java.util.stream.Collectors;
import tools.jackson.databind.json.JsonMapper;

/** Athena 와 휴가 API 를 흉내 낸다. 받은 SQL 을 메모리 DB 에서 그대로 실행해 버전·기간 조건까지 확인한다. */
final class FakeLake {
    private FakeLake() {}
    static final List<String> SQL = new CopyOnWriteArrayList<>(), BODY = new CopyOnWriteArrayList<>(); static volatile boolean broken; private static final Map<String, String> TIME = new HashMap<>();
    private static final String I = "arn:aws:connect:ap-northeast-2:1:instance/i-1", AG = I + "/agent/", SH = I + "/shift-activity/";
    private static Connection db() throws SQLException { return DriverManager.getConnection("jdbc:h2:mem:lake;DATABASE_TO_LOWER=TRUE;CASE_INSENSITIVE_IDENTIFIERS=TRUE;DB_CLOSE_DELAY=-1"); }
    /** 한국 시각을 데이터 레이크처럼 UTC 로 */
    private static String utc(LocalDate d, int hour) { return d.atTime(hour, 0).atZone(SimSource.KST).withZoneSameInstant(ZoneOffset.UTC).format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")); }

    static void fill() throws SQLException {
        LocalDate d = LocalDate.now(SimSource.KST), m = d.plusDays(1); String day = utc(d, 9), old = utc(d.minusDays(3), 9);
        try (var c = db(); var s = c.createStatement()) { s.execute("create schema if not exists \"lake\""); }
        table("forecast_groups", "forecast_group_arn,forecast_group_name,forecast_group_version", I + "/forecast-group/f1|기본 예측|1");
        table("demand_group", "demand_group_arn,demand_group_name,forecast_group_arn,demand_group_version,is_deleted", "x/d1|옛 이름|x/f1|1|false", "x/d1|주문 묶음|x/f1|2|false", "x/d2|환불 묶음|x/f1|1|false", "x/d3|지운 묶음|x/f1|1|false", "x/d3|지운 묶음|x/f1|2|true");
        table("demand_group_definitions", "demand_group_arn,queue_id,channel,demand_group_version", "x/d1|q1|VOICE|2", "x/d2|q2|VOICE|1");
        table("schedule_goals", "entity_arn,channel,start_date_timestamp,end_date_timestamp,goal_service_level_percentage,goal_service_level_seconds,last_updated_timestamp", "x/f1|VOICE|" + old + "||80|30|" + old);
        table("staffing_groups", "staffing_group_arn,staffing_group_name,staffing_group_version", "x/s1|1팀|1"); table("staffing_group_supervisors", "staffing_group_arn,supervisor_arn,staffing_group_version", "x/s1|" + AG + "u1|1");
        table("shift_profiles", "shift_profile_arn,shift_profile_name,shift_profile_version", "x/p1|주간|1", "x/p2|늦은 조|1"); table("shift_rotation_patterns", "shift_rotation_pattern_arn,shift_rotation_pattern_name,shift_rotation_pattern_version", "x/r1|격주|1"); table("shift_rotation_steps", "shift_rotation_pattern_arn,step_id,shift_profile_arn,duration,shift_rotation_pattern_version", "x/r1|2|x/p2|2주|1", "x/r1|1|x/p1|1주|1");
        table("shift_activities", "shift_activity_arn,shift_activity_name,type,sub_type,is_adherence_tracked,is_paid,shift_activity_version", SH + "a-meal|점심|NON_PRODUCTIVE|BREAK_OR_MEAL|true|false|1", SH + "a-off|연차|LEAVE||false|true|1");
        table("staff_scheduling_profile", "agent_arn,staffing_group_arn,shift_profile_arn,shift_rotation_pattern_arn,staff_scheduling_profile_version", AG + "u1|x/s1|x/p1||1", AG + "u2|x/s1||x/r1|1"); table("staff_demand_group", "agent_arn,demand_group_arn,priority,staff_demand_group_version", AG + "u1|x/d2|LOW|1", AG + "u1|x/d1|HIGH|1", AG + "u2|x/d2|HIGH|1");
        table("short_term_forecasts", "queue_id,channel,forecast_interval_start_time,contact_volume,average_handle_time,contact_volume_override,average_handle_time_override,is_published,forecast_group_version,computed_time", "q1|VOICE|" + day + "|10|200|||true|1|" + old, "q1|VOICE|" + day + "|12|210|15||true|2|" + old, "q2|VOICE|" + day + "|9|200|||false|1|" + old, "q1|VOICE|" + utc(m, 9) + "|11|200|||true|1|" + old);
        table("long_term_forecasts", "queue_id,channel,forecast_interval_start_time,contact_volume,average_handle_time,contact_volume_override,average_handle_time_override,is_published,forecast_group_version,computed_time", "q1|VOICE|" + utc(m, 0) + "|900|200|||true|1|" + old);
        table("intraday_forecasts", "queue_arn,channel,forecast_interval_start_timestamp,contact_volume,average_handle_time,creation_timestamp", I + "/queue/q1|VOICE|" + day + "|13|205|" + day);
        table("schedule_metrics", "entity_arn,channel,interval_start_timestamp,required_agent_count,scheduled_agent_count,required_agent_count_with_shrinkage,scheduled_agent_count_with_shrinkage,unplanned_shrinkage_percentage,scheduled_occupancy_with_shrinkage,scheduled_occupancy,projected_service_level_percentage_with_shrinkage,scheduled_service_level_percentage,projected_average_speed_of_answer_with_shrinkage,scheduled_average_speed_of_answer,last_updated_timestamp",
            "x/d1|ALL|" + day + "|4|4|5|3.5|12|||||||" + day, "x/d1|VOICE|" + day + "||||||||71.5||20||" + day);
        table("staff_shifts", "shift_id,agent_arn,shift_start_timestamp,shift_end_timestamp,shift_version", "w1|" + AG + "u1|" + day + "|" + utc(d, 17) + "|1", "w1|" + AG + "u1|" + day + "|" + utc(d, 18) + "|2");
        table("staff_shift_activities", "shift_id,activity_id,shift_activity_arn,activity_start_timestamp,activity_end_timestamp,is_overtime,shift_version", "w1|old|" + SH + "a-meal|" + utc(d, 11) + "|" + utc(d, 12) + "|false|1", "w1|n1||" + day + "|" + utc(d, 18) + "|false|2", "w1|n2|" + SH + "a-meal|" + utc(d, 12) + "|" + utc(d, 13) + "|false|2");
        table("staff_timeoffs", "timeoff_id,agent_arn,shift_activity_arn,timeoff_start_timestamp,timeoff_end_timestamp,timeoff_status,effective_timeoff_hours,last_updated_timestamp,timeoff_version", "t1|" + AG + "u1|" + SH + "a-off|" + utc(m, 9) + "|" + utc(m, 18) + "|WAITING_APPROVE|8|" + old + "|1");
        table("staff_timeoff_balance_changes", "agent_arn,shift_activity_arn,remaining_balance_in_hours,timeoff_balance_version", AG + "u1|" + SH + "a-off|48|1", AG + "u1|" + SH + "a-off|40|2");
        TIME.put("t1", time("t1", "u1", m.atTime(9, 0).atZone(SimSource.KST).toEpochSecond(), m.atTime(18, 0).atZone(SimSource.KST).toEpochSecond(), "AWAITING_APPROVAL", ""));
    }
    private static void table(String name, String cols, String... rows) throws SQLException {
        String[] c = (cols + ",instance_id" + (cols.contains("is_deleted") ? "" : ",is_deleted")).split(",");
        try (var db = db(); var s = db.createStatement()) {
            s.execute("create table if not exists \"lake\".\"" + name + "\"(" + Arrays.stream(c).map(x -> x + (x.matches(".*(_timestamp|_time)") && !x.contains("handle") ? " timestamp" : x.startsWith("is_") ? " boolean" : x.endsWith("_version") ? " int" : " varchar")).collect(Collectors.joining(",")) + ")");
            for (String r : rows) { String[] v = Arrays.copyOf((r + "|" + I).split("\\|", -1), c.length); if (v[c.length - 1] == null) v[c.length - 1] = "false"; s.execute("insert into \"lake\".\"" + name + "\" values(" + Arrays.stream(v).map(x -> x.isEmpty() ? "null" : "'" + x + "'").collect(Collectors.joining(",")) + ")"); }
        }
    }
    static String answer(String path, String in) {
        try {
            String[] at = path.split("/"); if (at.length == 2) { SQL.add(JsonMapper.shared().readTree(in).get("QueryString").asString()); return "{\"QueryExecutionId\":\"" + (SQL.size() - 1) + "\"}"; }
            String id = at[2]; if (at.length == 3) return "{\"QueryExecution\":{\"QueryExecutionId\":\"" + id + "\",\"Status\":{\"State\":\"" + (broken ? "FAILED\",\"StateChangeReason\":\"권한 없음" : "SUCCEEDED") + "\"}}}";
            List<Object> rows = new ArrayList<>(), info = new ArrayList<>();
            try (var c = db(); var s = c.createStatement(); var r = s.executeQuery(SQL.get(Integer.parseInt(id)))) {
                var m = r.getMetaData(); List<Object> head = new ArrayList<>(); for (int i = 1; i <= m.getColumnCount(); i++) { info.add(Map.of("Name", m.getColumnLabel(i).toLowerCase(), "Type", "varchar")); head.add(Map.of("VarCharValue", m.getColumnLabel(i))); } rows.add(Map.of("Data", head));
                while (r.next()) { List<Object> l = new ArrayList<>(); for (int i = 1; i <= m.getColumnCount(); i++) { String v = r.getString(i); l.add(v == null ? Map.of() : Map.of("VarCharValue", v)); } rows.add(Map.of("Data", l)); }
            }
            return JsonMapper.shared().writeValueAsString(Map.of("ResultSet", Map.of("Rows", rows, "ResultSetMetadata", Map.of("ColumnInfo", info))));
        } catch (Exception e) { e.printStackTrace(); throw new IllegalStateException(e); }
    }
    private static String time(String id, String user, long a, long b, String status, String issue) {
        return "{\"TimeOffId\":\"" + id + "\",\"UserId\":\"" + user + "\",\"ShiftActivityId\":\"a-off\",\"StartAt\":" + a + ",\"EndAt\":" + b + ",\"Status\":\"" + status + "\",\"UpdatedAt\":" + Instant.now().getEpochSecond() + ",\"ValidationResults\":[" + (issue.isEmpty() ? "" : "{\"Severity\":\"ERROR\",\"Code\":\"" + issue + "\"}") + "]}";
    }
    static synchronized String timeOff(String path, String in) {
        if (!in.isEmpty()) BODY.add(in); Matcher m = Pattern.compile("/scheduling/instances/i-1/users/(\\w+)/(timeoffs|timeoff-balances)(?:/([\\w-]+))?(?:/(\\w+))?").matcher(path); if (!m.matches()) throw new IllegalStateException(path);
        if (m.group(2).equals("timeoff-balances")) return "{}"; String id = m.group(3), act = m.group(4);
        if (id == null) { var q = JsonMapper.shared().readTree(in); TIME.put("t2", time("t2", m.group(1), q.get("StartAt").asLong(), q.get("EndAt").asLong(), "AWAITING_APPROVAL", "")); return "{\"TimeOffId\":\"t2\"}"; }
        if (act != null) { boolean ok = !act.equals("approve") || in.contains("OVERRIDE"); String t = TIME.get(id); TIME.put(id, (ok ? t.replace("AWAITING_APPROVAL", "APPROVED").replaceAll("\"ValidationResults\":\\[.*]", "\"ValidationResults\":[]") : t.replaceAll("\"ValidationResults\":\\[.*]", "\"ValidationResults\":[{\"Severity\":\"ERROR\",\"Code\":\"INSUFFICIENT_USER_TIME_OFF_BALANCE\"}]"))); return "{\"TimeOffId\":\"" + id + "\"}"; }
        return TIME.get(id);
    }
}
