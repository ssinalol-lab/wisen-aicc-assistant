package com.gsn.wisen.call;

import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** 유사 상담 사례: 비슷한 문의가 먼저 나오고, 점수가 낮은 통화·자기 자신은 빠지고, 개인정보는 가려진다 */
class SimilarCasesTest {
    static JdbcTemplate db; static SimilarCases sim;

    static void call(String id, String sc, double total, String cust, String agent) {
        var j = new ObjectMapper().writeValueAsString(List.of(Map.of("r", "c", "t", cust), Map.of("r", "a", "t", agent)));
        db.update("INSERT INTO call_record VALUES (?,?,?,?,?,?,?,?,?)", id, "2026-12-20", "10:00", sc, "제목", total, j, null, "{\"code\":\"CT1\",\"type\":\"미수령\"}");
    }

    @BeforeAll static void init() {
        var ds = new JdbcDataSource(); ds.setURL("jdbc:h2:mem:sim;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1"); db = new JdbcTemplate(ds);
        db.execute("CREATE TABLE call_record (id varchar(40), call_date varchar(10), call_time varchar(5), scenario_id varchar(10), title varchar(200), total double precision, lines_json varchar(9000), summary_json varchar(9000), qa_json varchar(9000))");
        call("A", "S1", 95, "배송완료로 나오는데 택배를 못 받았어요. 연락처 010-1234-5678", "택배사에 배송 위치를 확인하고 연락드리겠습니다.");
        call("B", "S1", 85, "배송완료인데 택배를 못 받았어요", "확인해 보겠습니다.");
        call("C", "S2", 95, "비밀번호가 잠겨서 로그인이 안 돼요", "오류 횟수를 초기화했습니다.");
        call("D", "S3", 40, "배송완료로 뜨는데 택배를 못 받았어요", "모르겠습니다.");
        var e = new SearchEngine(); e.rebuild(List.of(), List.of(new TypeCode("CT1", "배송", "배송", "미수령")), Settings.defaults(), Map.of());
        sim = new SimilarCases(db, new ObjectMapper(), e, new Summarizer(e, null));
    }

    @Test void bestHandledSimilarCallFirst() {
        var r = sim.find("X", List.of(new Line("c", "택배 배송완료라는데 못 받았어요")), "CT1", 3);
        assertEquals("A", r.get(0).callId()); assertTrue(r.get(0).why().contains("같은 상담유형"));
        assertTrue(r.stream().noneMatch(x -> x.callId().equals("B") || x.callId().equals("D")));
        assertFalse(r.get(0).inquiry().contains("1234-5678"));
    }

    @Test void ownCallAndEmptyTalkAreExcluded() {
        assertTrue(sim.find("A", List.of(new Line("c", "택배 배송완료라는데 못 받았어요")), "CT1", 3).stream().noneMatch(x -> x.callId().equals("A")));
        assertTrue(sim.find("X", List.of(new Line("a", "무엇을 도와드릴까요?")), null, 3).isEmpty());
    }
}
