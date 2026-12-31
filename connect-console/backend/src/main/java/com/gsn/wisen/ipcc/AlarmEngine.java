package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.*;
import com.gsn.wisen.ipcc.Model.Queue;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;

/**
 * 알림 규칙 판정. 조건이 정해진 시간 이상 이어질 때만 올리고, 같은 알림은 풀릴 때까지 다시 보내지 않는다.
 * 주의에서 경고로 나빠지면 등급만 올린다. DB·발송은 LiveService 가 맡는다.
 */
final class AlarmEngine {
    record Rule(long id, String kind, String name, Double warn, Double crit, int holdSec, String channels, String receivers, boolean enabled) {}
    record Change(String type, Alarm alarm) {}            // RAISE, UPGRADE, CLEAR
    static final class Alarm {
        long dbId; final Rule rule; final String targetId, target, centerId; String level, text; final LocalDateTime raisedAt; LocalDateTime clearedAt;
        Alarm(Rule r, String id, String t, String c, String l, String x, LocalDateTime at) { rule = r; targetId = id; target = t; centerId = c; level = l; text = x; raisedAt = at; }
    }
    private record Hit(String level, String text) {}
    private final Map<String, LocalDateTime> since = new HashMap<>(), critSince = new HashMap<>();
    final Map<String, Alarm> active = new LinkedHashMap<>();

    List<Change> evaluate(List<Rule> rules, Snapshot s, Map<String, int[]> sl, Map<String, int[]> quality, int lines, Map<String, Queue> queues, Map<String, Agent> agents) {
        List<Change> out = new ArrayList<>(); Set<String> seen = new HashSet<>();
        for (Rule r : rules) {
            if (!r.enabled()) continue;
            if (r.kind().equals("TRUNK")) { double use = 100.0 * s.concurrent() / Math.max(lines, 1); step(r, "TRUNK", "전화 회선", null, level(r, use, "동시 통화 %d건, 회선 %d개의 %.0f%%".formatted(s.concurrent(), lines, use)), s.at(), seen, out); }
            else if (Set.of("SL_DROP", "MAX_WAIT", "WAITING", "QUALITY").contains(r.kind())) for (QueueNow q : s.queues()) {
                Queue d = queues.get(q.id()); if (d == null) continue;
                step(r, d.id(), d.name(), d.centerId(), queueHit(r, q, d, (r.kind().equals("QUALITY") ? quality : sl).get(q.id())), s.at(), seen, out);
            } else for (AgentNow a : s.agents()) {
                Agent d = agents.get(a.id()); if (d == null || a.since() == null) continue;
                step(r, d.id(), d.name(), d.centerId(), agentHit(r, a, s.at()), s.at(), seen, out);
            }
        }
        for (var it = active.entrySet().iterator(); it.hasNext(); ) { var e = it.next(); if (!seen.contains(e.getKey())) { e.getValue().clearedAt = s.at(); out.add(new Change("CLEAR", e.getValue())); it.remove(); } }
        since.keySet().retainAll(seen); critSince.keySet().retainAll(seen);
        return out;
    }
    private Hit queueHit(Rule r, QueueNow q, Queue d, int[] v) {
        return switch (r.kind()) {
            case "SL_DROP" -> { if (v == null || v[1] + v[2] < 5) yield null; double now = 100.0 * v[0] / (v[1] + v[2]);
                yield level(r, d.slTarget() - now, "최근 15분 서비스레벨 %.0f%% (목표 %.0f%%)".formatted(now, d.slTarget())); }
            case "QUALITY" -> { if (v == null || v[1] < 10) yield null; double bad = 100.0 * v[0] / v[1]; yield level(r, bad, "최근 30분 저품질 통화 %.0f%% (%d건 중 %d건)".formatted(bad, v[1], v[0])); }
            case "MAX_WAIT" -> level(r, q.oldestSec(), "가장 오래 기다린 고객 %d초".formatted(q.oldestSec()));
            default -> level(r, q.waiting(), "대기 고객 %d명, 수신 가능 상담사 %d명".formatted(q.waiting(), q.available())); };
    }
    private Hit agentHit(Rule r, AgentNow a, LocalDateTime at) {
        String want = switch (r.kind()) { case "ACW_OVER" -> "ACW"; case "AWAY_OVER" -> "AWAY"; default -> "MISSED"; };
        if (!a.state().equals(want)) return null; long sec = Duration.between(a.since(), at).toSeconds();
        String what = switch (want) { case "ACW" -> "후처리"; case "AWAY" -> "이석"; default -> "걸려온 전화를 받지 않은 상태"; };
        return level(r, sec, "%s %s째".formatted(what, sec >= 60 ? sec / 60 + "분" : sec + "초"));
    }
    private static Hit level(Rule r, double v, String text) {
        if (r.crit() != null && v >= r.crit()) return new Hit("CRIT", text); return r.warn() != null && v >= r.warn() ? new Hit("WARN", text) : null;
    }
    private void step(Rule r, String id, String name, String center, Hit h, LocalDateTime at, Set<String> seen, List<Change> out) {
        if (h == null) return;
        String key = r.id() + ":" + id; seen.add(key); LocalDateTime s = since.computeIfAbsent(key, k -> at);
        if (h.level().equals("CRIT")) critSince.putIfAbsent(key, at); else critSince.remove(key);
        LocalDateTime cs = critSince.get(key); boolean crit = cs != null && Duration.between(cs, at).toSeconds() >= r.holdSec();
        if (Duration.between(s, at).toSeconds() < r.holdSec()) return;
        String level = crit || r.warn() == null ? "CRIT" : "WARN"; Alarm a = active.get(key);
        if (a == null) { a = new Alarm(r, id, name, center, level, h.text(), at); active.put(key, a); out.add(new Change("RAISE", a)); }
        else { a.text = h.text(); if (a.level.equals("WARN") && level.equals("CRIT")) { a.level = "CRIT"; out.add(new Change("UPGRADE", a)); } }
    }
}
