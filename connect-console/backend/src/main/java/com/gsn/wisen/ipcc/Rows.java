package com.gsn.wisen.ipcc;

import java.sql.Date;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;

/** 조회 결과를 화면으로 보낼 때 시각에 시간대가 붙지 않게 한다 (모든 시각은 한국 시간으로 저장·표시) */
final class Rows {
    private Rows() {}
    static List<Map<String, Object>> list(JdbcTemplate db, String sql, Object... args) {
        List<Map<String, Object>> l = db.queryForList(sql, args);
        for (var m : l) m.replaceAll((k, v) -> v instanceof Timestamp t ? t.toLocalDateTime() : v instanceof Date d ? d.toLocalDate() : v);
        return l;
    }
}
