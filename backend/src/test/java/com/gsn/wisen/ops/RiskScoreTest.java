package com.gsn.wisen.ops;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** 민원 위험도: 기본 설정으로 점수·단계·이유가 맞는지 */
class RiskScoreTest {
    static final RiskScore.Setting ST = new RiskScore.Setting(8, 30, 3, 15, 10, 30, 60, "high");
    static final List<RiskScore.Rule> RULES = List.of(new RiskScore.Rule("민원·소송", "소비자원에", "", 35), new RiskScore.Rule("책임자 요구", "책임자 바꿔", "", 20));
    static RiskScore.Utt u(int i, String t, String s, Integer lv) { return new RiskScore.Utt(i, t, s, lv); }

    @Test void calmCallIsOk() {
        var r = RiskScore.compute(List.of(u(0, "비밀번호가 잠겼어요", "neg", null), u(2, "감사합니다", "pos", null)), RULES, ST);
        assertEquals(8, r.score()); assertEquals("ok", r.level());
    }

    @Test void complaintCallIsHigh() {
        var r = RiskScore.compute(List.of(u(1, "아직도 안 왔어요", "neg", 2), u(3, "소비자원에 신고할 거예요. 책임자 바꿔 주세요", "neg", 3), u(5, "짜증 나네요", "neg", 2)), RULES, ST);
        assertEquals(35 + 20 + 28 + 15, r.score()); assertEquals("high", r.level());
        assertEquals("민원·소송", r.reasons().get(0).name()); assertEquals(3, r.reasons().get(0).segIdx());
    }

    @Test void limitsAndSettingsApply() {
        var many = java.util.stream.IntStream.range(0, 9).mapToObj(i -> u(i, "소비자원에 신고", "neg", 3)).toList();
        assertEquals(100, RiskScore.compute(many, RULES, ST).score());
        assertEquals(30, RiskScore.compute(many, List.of(), new RiskScore.Setting(8, 30, 10, 15, 10, 30, 60, "high")).score()); // 상한 30, 9연속은 기준 10 미만
        assertEquals("warn", RiskScore.compute(many, List.of(), new RiskScore.Setting(8, 30, 10, 15, 10, 30, 60, "high")).level());
    }
    @Test void neutralBreaksStreak() {
        var r = RiskScore.compute(List.of(u(0, "a", "neg", 1), u(1, "b", "neu", null), u(2, "c", "neg", 1), u(3, "d", "neg", 1)), List.of(), ST);
        assertEquals(12, r.score());
    }
}
