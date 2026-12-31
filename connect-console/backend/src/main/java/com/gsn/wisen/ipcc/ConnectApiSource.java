package com.gsn.wisen.ipcc;

import com.gsn.wisen.ipcc.Model.*;
import java.net.URI;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.connect.ConnectClient;
import software.amazon.awssdk.services.connect.model.*;
import software.amazon.awssdk.services.kinesis.KinesisClient;
import software.amazon.awssdk.services.kinesis.model.GetRecordsResponse;
import software.amazon.awssdk.services.kinesis.model.Shard;
import software.amazon.awssdk.services.kinesis.model.ShardIteratorType;
import tools.jackson.databind.ObjectMapper;

/**
 * 실제 Amazon Connect 어댑터.
 * 지금 값은 GetCurrentMetricData·GetCurrentUserData, 통계는 상담 기록(CTR) Kinesis 스트림, 목록은 SearchQueues·SearchUsers 로 받는다.
 * 자격 증명은 AWS 기본 순서(IAM 역할 → 환경 변수)를 따르며 설정 파일에 키를 두지 않는다.
 */
@Component
@ConditionalOnProperty(name = "cc.source", havingValue = "connect")
public class ConnectApiSource implements TelephonySource {
    private static final Logger log = LoggerFactory.getLogger(ConnectApiSource.class);
    private static final Map<String, String> STATUS = Map.ofEntries(Map.entry("available", "AVAILABLE"), Map.entry("수신 가능", "AVAILABLE"), Map.entry("offline", "OFFLINE"), Map.entry("휴식", "BREAK"), Map.entry("break", "BREAK"),
        Map.entry("식사", "MEAL"), Map.entry("lunch", "MEAL"), Map.entry("교육", "TRAINING"), Map.entry("training", "TRAINING"), Map.entry("이석", "AWAY"), Map.entry("away", "AWAY"), Map.entry("업무", "WORK"));
    private final ConnectClient connect; private final KinesisClient kinesis; private final CcProps.Connect cfg; private final Directory dir; private final ContactStore store; private final JdbcTemplate db; private final ObjectMapper om; private final CtrParser parser;
    private final Map<String, String> iterators = new HashMap<>(); private List<String> routing = List.of(); private Snapshot prev;
    private volatile LocalDateTime lastSnapshot, lastIngest; private volatile String error;

    public ConnectApiSource(CcProps props, Directory dir, ContactStore store, JdbcTemplate db, ObjectMapper om) {
        cfg = props.connect(); this.dir = dir; this.store = store; this.db = db; this.om = om; parser = new CtrParser(cfg);
        if (cfg.instanceId().isBlank()) throw new IllegalStateException("CC_CONNECT_INSTANCE_ID 를 넣어 주세요.");
        if (!cfg.ctrStream().isBlank() && cfg.customerSalt().isBlank()) log.warn("CC_CUSTOMER_SALT 가 비어 있어 재인입·FCR 을 계산하지 않습니다.");
        if (props.demoLogin()) log.warn("실제 콜 데이터에 연결하는데 계정 고르기 로그인(CC_DEMO_LOGIN)이 켜져 있습니다. 시험이 끝나면 끄고 SSO 를 붙이세요.");
        var c = ConnectClient.builder().region(Region.of(cfg.region())); if (!cfg.endpoint().isBlank()) c.endpointOverride(URI.create(cfg.endpoint())); connect = c.build();
        var k = KinesisClient.builder().region(Region.of(cfg.region())); if (!cfg.kinesisEndpoint().isBlank()) k.endpointOverride(URI.create(cfg.kinesisEndpoint())); kinesis = cfg.ctrStream().isBlank() ? null : k.build();
    }
    @Override public LocalDateTime now() { return LocalDateTime.now(SimSource.KST).withNano(0); }

    /** 센터·팀은 사용자 계층(1단계=센터, 마지막 단계=팀), 상담그룹의 센터·대표번호는 큐 태그 center·dnis 로 받는다 */
    @Override public void syncDirectory() {
        Map<String, HierarchyPath> groups = new HashMap<>(); Map<String, Center> centers = new LinkedHashMap<>();
        for (var g : connect.listUserHierarchyGroupsPaginator(b -> b.instanceId(cfg.instanceId())).userHierarchyGroupSummaryList())
            groups.put(g.id(), connect.describeUserHierarchyGroup(b -> b.instanceId(cfg.instanceId()).hierarchyGroupId(g.id())).hierarchyGroup().hierarchyPath());
        groups.values().forEach(p -> { if (p != null && p.levelOne() != null) centers.put(p.levelOne().id(), new Center(p.levelOne().id(), p.levelOne().name())); });
        List<com.gsn.wisen.ipcc.Model.Queue> queues = new ArrayList<>();
        for (var q : connect.searchQueuesPaginator(b -> b.instanceId(cfg.instanceId())).queues()) {
            if (q.name() == null || q.status() == QueueStatus.DISABLED) continue;      // 이름이 없는 것은 상담사 개인 큐
            String c = q.tags().get("center"); queues.add(new com.gsn.wisen.ipcc.Model.Queue(q.queueId(), q.name(), centers.values().stream().filter(x -> x.name().equals(c)).map(Center::id).findFirst().orElse(null), q.tags().get("dnis"), 80));
        }
        List<Agent> agents = new ArrayList<>();
        for (var u : connect.searchUsersPaginator(b -> b.instanceId(cfg.instanceId())).users()) {
            HierarchyPath p = groups.get(u.hierarchyGroupId() == null ? "" : u.hierarchyGroupId()); var i = u.identityInfo(); String name = i == null ? "" : (Objects.toString(i.lastName(), "") + Objects.toString(i.firstName(), "")).trim();
            agents.add(new Agent(u.id(), name.isEmpty() ? u.username() : name, p == null || p.levelOne() == null ? null : p.levelOne().id(), team(p)));
        }
        routing = connect.listRoutingProfilesPaginator(b -> b.instanceId(cfg.instanceId())).routingProfileSummaryList().stream().map(RoutingProfileSummary::id).toList();
        List<String> added = dir.merge(List.copyOf(centers.values()), queues, agents); if (!added.isEmpty()) log.info("새 항목 {}개를 통계에 추가: {}", added.size(), added.stream().limit(10).toList());
        if (kinesis != null) shards();
    }
    private static String team(HierarchyPath p) {
        if (p == null) return null; String t = null; for (HierarchyGroupSummary g : Arrays.asList(p.levelTwo(), p.levelThree(), p.levelFour(), p.levelFive())) if (g != null) t = g.name(); return t;
    }

    @Override public Snapshot snapshot() {
        try {
            LocalDateTime at = now(); Map<String, Map<String, Double>> m = new HashMap<>(); List<String> ids = List.copyOf(dir.queues().keySet());
            var metrics = new ArrayList<CurrentMetric>(); for (String n : List.of("CONTACTS_IN_QUEUE", "AGENTS_STAFFED", "AGENTS_AVAILABLE", "AGENTS_ON_CONTACT", "AGENTS_AFTER_CONTACT_WORK", "AGENTS_NON_PRODUCTIVE")) metrics.add(CurrentMetric.builder().name(n).unit(Unit.COUNT).build());
            metrics.add(CurrentMetric.builder().name("OLDEST_CONTACT_AGE").unit(Unit.SECONDS).build());
            for (int i = 0; i < ids.size(); i += 100) { List<String> part = ids.subList(i, Math.min(i + 100, ids.size())); String next = null;
                do { String token = next; var r = connect.getCurrentMetricData(b -> b.instanceId(cfg.instanceId()).filters(f -> f.queues(part).channels(Channel.VOICE)).groupings(Grouping.QUEUE).currentMetrics(metrics).maxResults(100).nextToken(token));
                    for (var x : r.metricResults()) for (var c : x.collections()) if (c.value() != null) m.computeIfAbsent(x.dimensions().queue().id(), k -> new HashMap<>()).put(c.metric().nameAsString(), c.value());
                    next = r.nextToken(); } while (next != null); }
            Map<String, AgentNow> agents = new LinkedHashMap<>(); int concurrent = 0;
            for (int i = 0; i < routing.size(); i += 100) { List<String> part = routing.subList(i, Math.min(i + 100, routing.size())); String next = null;
                do { String token = next; var r = connect.getCurrentUserData(b -> b.instanceId(cfg.instanceId()).filters(f -> f.routingProfiles(part)).maxResults(100).nextToken(token));
                    for (var u : r.userDataList()) { AgentNow a = agent(u); agents.put(a.id(), a); if (a.state().equals("ON_CONTACT")) concurrent++; }
                    next = r.nextToken(); } while (next != null); }
            for (String id : dir.agents().keySet()) agents.putIfAbsent(id, new AgentNow(id, "OFFLINE", null, null, null, null));
            List<QueueNow> qs = new ArrayList<>(); int waiting = 0;
            for (String id : ids) { var v = m.getOrDefault(id, Map.of()); int w = i(v, "CONTACTS_IN_QUEUE"); waiting += w; qs.add(new QueueNow(id, w, i(v, "OLDEST_CONTACT_AGE"), i(v, "AGENTS_STAFFED"), i(v, "AGENTS_AVAILABLE"), i(v, "AGENTS_ON_CONTACT"), i(v, "AGENTS_AFTER_CONTACT_WORK"), i(v, "AGENTS_NON_PRODUCTIVE"))); }
            Snapshot s = new Snapshot(at, List.copyOf(agents.values()), qs, concurrent + waiting); accrue(s); prev = s; lastSnapshot = at; error = null; return s;
        } catch (RuntimeException e) { error = e.getMessage(); throw e; }
    }
    private static int i(Map<String, Double> v, String k) { return v.getOrDefault(k, 0d).intValue(); }
    static AgentNow agent(UserData u) {
        AgentContactReference c = u.contacts().stream().filter(x -> x.channel() == Channel.VOICE).findFirst().orElse(null);
        if (c != null) { String s = switch (c.agentContactStateAsString()) { case "ENDED" -> "ACW"; case "MISSED", "REJECTED", "ERROR" -> "MISSED"; default -> "ON_CONTACT"; };
            return new AgentNow(u.user().id(), s, CtrParser.kst(c.stateStartTimestamp()), c.queue() == null ? null : c.queue().id(), c.contactId(), c.initiationMethodAsString()); }
        String name = u.status() == null || u.status().statusName() == null ? "Offline" : u.status().statusName();
        return new AgentNow(u.user().id(), STATUS.getOrDefault(name.toLowerCase(Locale.ROOT), "WORK"), u.status() == null ? null : CtrParser.kst(u.status().statusStartTimestamp()), null, null, null);
    }
    /** 직전 수집부터 지금까지를 그때 상태의 시간으로 더한다. 수집이 1분 넘게 끊겼으면 모르는 시간이라 더하지 않는다 */
    private void accrue(Snapshot s) {
        if (prev == null || Duration.between(prev.at(), s.at()).toSeconds() > 60) return; List<Span> spans = new ArrayList<>();
        for (AgentNow a : prev.agents()) { if (a.state().equals("OFFLINE")) continue; spans.add(new Span(a.id(), "LOGIN", prev.at(), s.at())); if (!Set.of("AVAILABLE", "ON_CONTACT", "ACW").contains(a.state())) spans.add(new Span(a.id(), a.state(), prev.at(), s.at())); }
        store.addAgentTime(spans);
    }

    // ── 상담 기록 스트림 ──
    private void shards() {
        for (Shard s : kinesis.listShards(b -> b.streamName(cfg.ctrStream())).shards()) if (!iterators.containsKey(s.shardId())) {
            String at = db.query("select v from cc_meta where k=?", (r, i) -> r.getString(1), "ctr:" + s.shardId()).stream().findFirst().orElse(null); if ("CLOSED".equals(at)) continue;
            iterators.put(s.shardId(), kinesis.getShardIterator(b -> { b.streamName(cfg.ctrStream()).shardId(s.shardId()); if (at == null) b.shardIteratorType(ShardIteratorType.TRIM_HORIZON); else b.shardIteratorType(ShardIteratorType.AFTER_SEQUENCE_NUMBER).startingSequenceNumber(at); }).shardIterator());
        }
    }
    @Override public int ingest() {
        if (kinesis == null) return 0; int n = 0; if (iterators.isEmpty()) shards();
        for (String shard : List.copyOf(iterators.keySet())) {
            GetRecordsResponse r;
            try { r = kinesis.getRecords(b -> b.shardIterator(iterators.get(shard)).limit(1000)); }
            catch (software.amazon.awssdk.services.kinesis.model.ExpiredIteratorException e) { iterators.remove(shard); shards(); continue; }
            for (var rec : r.records()) try { var c = parser.parse(om.readTree(rec.data().asByteArray())); if (c.isPresent() && store.upsert(c.get())) n++; } catch (tools.jackson.core.JacksonException | java.time.format.DateTimeParseException e) { log.error("상담 기록을 읽지 못해 건너뜀 (순번 {})", rec.sequenceNumber(), e); }
            if (!r.records().isEmpty()) checkpoint(shard, r.records().getLast().sequenceNumber());
            if (r.nextShardIterator() == null) { iterators.remove(shard); checkpoint(shard, "CLOSED"); shards(); } else iterators.put(shard, r.nextShardIterator());
        }
        lastIngest = now(); return n;
    }
    private void checkpoint(String shard, String v) { if (db.update("update cc_meta set v=? where k=?", v, "ctr:" + shard) == 0) db.update("insert into cc_meta values(?,?)", "ctr:" + shard, v); }

    @Override public Map<String, int[]> recentSl(LocalDateTime at, int slSec) {
        Map<String, int[]> out = new HashMap<>();
        db.query("select queue_id, sum(case when outcome='ANSWERED' and queue_sec<=? then 1 else 0 end), sum(case when outcome='ANSWERED' then 1 else 0 end), sum(case when outcome='QUEUE_ABANDON' and queue_sec>? then 1 else 0 end) from cc_contact where method='INBOUND' and ymd=? and updated_at>? and queue_id is not null group by queue_id",
            r -> { out.put(r.getString(1), new int[]{r.getInt(2), r.getInt(3), r.getInt(4)}); }, slSec, slSec, java.sql.Date.valueOf(at.toLocalDate()), Timestamp.valueOf(at.minusMinutes(15)));
        return out;
    }
    @Override public Map<String, int[]> recentQuality(LocalDateTime at) {
        Map<String, int[]> out = new HashMap<>();
        db.query("select queue_id, sum(case when quality<3.5 then 1 else 0 end), count(quality) from cc_contact where ymd=? and updated_at>? and queue_id is not null and quality is not null group by queue_id",
            r -> { out.put(r.getString(1), new int[]{r.getInt(2), r.getInt(3)}); }, java.sql.Date.valueOf(at.toLocalDate()), Timestamp.valueOf(at.minusMinutes(30)));
        return out;
    }
    @Override public MonitorResult monitor(String contactId, String userId, String capability) {
        if (userId == null || userId.isBlank()) return new MonitorResult(false, false, "이 계정에 Amazon Connect 사용자 ID가 연결돼 있지 않습니다.", null);
        connect.monitorContact(b -> b.instanceId(cfg.instanceId()).contactId(contactId).userId(userId).allowedMonitorCapabilities(MonitorCapability.SILENT_MONITOR, MonitorCapability.BARGE));
        return new MonitorResult(true, false, "BARGE".equals(capability) ? "소프트폰(CCP) 창에서 개입을 눌러 통화에 참여하세요." : "소프트폰(CCP) 창에서 감청이 시작됩니다.", cfg.ccpUrl().isBlank() ? null : cfg.ccpUrl());
    }
    @Override public Status status() { return new Status("Amazon Connect", false, false, lastSnapshot, lastIngest, error); }
}
