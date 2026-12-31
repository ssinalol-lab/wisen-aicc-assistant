package com.gsn.wisen.ipcc;

import static org.junit.jupiter.api.Assertions.*;

import com.gsn.wisen.ipcc.Model.*;
import com.gsn.wisen.ipcc.Model.Queue;
import java.time.LocalDateTime;
import java.util.*;
import org.junit.jupiter.api.Test;

class AlarmEngineTest {
    private final LocalDateTime t0 = LocalDateTime.of(2026, 12, 21, 10, 0);
    private final Map<String, Queue> queues = Map.of("Q", new Queue("Q", "주문", "C", "대표", 80)); private final Map<String, Agent> agents = Map.of("A", new Agent("A", "김하린", "C", "1팀"));
    private final AlarmEngine engine = new AlarmEngine();

    private List<String> at(int sec, AlarmEngine.Rule rule, int waiting, int[] sl, AgentNow agent) {
        Snapshot s = new Snapshot(t0.plusSeconds(sec), agent == null ? List.of() : List.of(agent), List.of(new QueueNow("Q", waiting, 0, 0, 0, 0, 0, 0)), 0);
        return engine.evaluate(List.of(rule), s, sl == null ? Map.of() : Map.of("Q", sl), Map.of(), 100, queues, agents).stream().map(c -> c.type() + ":" + c.alarm().level).toList();
    }
    @Test void 지속시간을_채워야_알리고_풀릴_때까지_다시_알리지_않는다() {
        var r = new AlarmEngine.Rule(1, "WAITING", "대기", 5d, 10d, 60, "대시보드", "", true);
        assertEquals(List.of(), at(0, r, 6, null, null)); assertEquals(List.of(), at(50, r, 6, null, null)); assertEquals(List.of("RAISE:WARN"), at(60, r, 6, null, null));
        assertEquals(List.of(), at(70, r, 7, null, null));
        assertEquals(List.of(), at(80, r, 12, null, null)); assertEquals(List.of("UPGRADE:CRIT"), at(140, r, 12, null, null)); assertEquals(List.of("CLEAR:CRIT"), at(150, r, 2, null, null));
        assertEquals(List.of(), at(160, r, 6, null, null));   // 다시 넘으면 지속 시간부터 새로 센다
    }
    @Test void 잠깐_풀리면_지속시간을_처음부터_센다() {
        var r = new AlarmEngine.Rule(1, "WAITING", "대기", 5d, null, 60, "대시보드", "", true);
        at(0, r, 6, null, null); at(50, r, 0, null, null); assertEquals(List.of(), at(60, r, 6, null, null)); assertEquals(List.of("RAISE:WARN"), at(120, r, 6, null, null));
    }
    @Test void 서비스레벨은_목표와의_차이로_판정하고_통화가_적으면_판정하지_않는다() {
        var r = new AlarmEngine.Rule(1, "SL_DROP", "SL", 5d, 10d, 0, "대시보드", "", true);
        assertEquals(List.of(), at(0, r, 0, new int[]{0, 4, 0}, null)); assertEquals(List.of(), at(10, r, 0, new int[]{76, 95, 5}, null)); assertEquals(List.of("RAISE:WARN"), at(20, r, 0, new int[]{75, 95, 5}, null)); assertEquals(List.of("UPGRADE:CRIT"), at(30, r, 0, new int[]{70, 95, 5}, null));
    }
    @Test void 상담사_후처리는_상태가_시작된_때부터_센다() {
        var r = new AlarmEngine.Rule(1, "ACW_OVER", "후처리", 300d, 600d, 0, "대시보드", "", true); AgentNow a = new AgentNow("A", "ACW", t0.minusSeconds(290), null, null, null);
        assertEquals(List.of(), at(0, r, 0, null, a)); assertEquals(List.of("RAISE:WARN"), at(10, r, 0, null, a)); assertEquals(List.of("CLEAR:WARN"), at(20, r, 0, null, new AgentNow("A", "AVAILABLE", t0.plusSeconds(20), null, null, null)));
    }
}
