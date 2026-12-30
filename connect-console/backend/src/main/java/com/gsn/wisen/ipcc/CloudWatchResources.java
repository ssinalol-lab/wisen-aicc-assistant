package com.gsn.wisen.ipcc;

import java.time.*;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.cloudwatch.CloudWatchClient;
import software.amazon.awssdk.services.cloudwatch.model.*;

/**
 * 실제 서버 자원: CloudWatch GetMetricData 로 1분마다 한 번 읽어 둔다 (화면 갱신마다 부르지 않음).
 * CPU 는 AWS/EC2 CPUUtilization, 메모리·디스크·GPU 는 CloudWatch 에이전트(CWAgent) 지표.
 * 에이전트 설정에서 aggregation_dimensions 를 [["InstanceId"]] 로 두어 InstanceId 하나로 묶인 값이 있어야 한다 (README 참고).
 * 서버 목록: cc.cloudwatch.servers = "id|이름|역할|인스턴스ID|gpu,..." (gpu 는 GPU 서버만)
 */
@Component
@ConditionalOnProperty(name = "cc.resources", havingValue = "cloudwatch")
class CloudWatchResources implements ResourceSource {
    private static final Logger log = LoggerFactory.getLogger(CloudWatchResources.class);
    private record Target(String id, String name, String role, String instance, boolean gpu) {}
    private final CloudWatchClient cw; private final List<Target> targets = new ArrayList<>(); private volatile List<Server> last = List.of(); private volatile String error;

    CloudWatchResources(@Value("${cc.cloudwatch.region:${cc.connect.region}}") String region, @Value("${cc.cloudwatch.servers:}") String servers) {
        cw = CloudWatchClient.builder().region(Region.of(region)).build();
        for (String s : servers.split(",")) { String[] p = s.trim().split("\\|"); if (p.length >= 4) targets.add(new Target(p[0], p[1], p[2], p[3], p.length > 4 && p[4].equals("gpu"))); }
        if (targets.isEmpty()) log.warn("cc.cloudwatch.servers 가 비어 있어 서버 자원이 표시되지 않습니다");
    }

    private static MetricDataQuery q(String id, String ns, String metric, String instance) {
        return MetricDataQuery.builder().id(id).returnData(true).metricStat(MetricStat.builder().period(60).stat("Average")
            .metric(Metric.builder().namespace(ns).metricName(metric).dimensions(Dimension.builder().name("InstanceId").value(instance).build()).build()).build()).build();
    }

    @Scheduled(fixedDelay = 60_000, initialDelay = 2_000)
    void poll() {
        if (targets.isEmpty()) return;
        try {
            List<MetricDataQuery> qs = new ArrayList<>();
            for (int i = 0; i < targets.size(); i++) { Target t = targets.get(i);
                qs.add(q("c" + i, "AWS/EC2", "CPUUtilization", t.instance())); qs.add(q("m" + i, "CWAgent", "mem_used_percent", t.instance())); qs.add(q("d" + i, "CWAgent", "disk_used_percent", t.instance()));
                if (t.gpu()) { qs.add(q("g" + i, "CWAgent", "nvidia_smi_utilization_gpu", t.instance())); qs.add(q("gu" + i, "CWAgent", "nvidia_smi_memory_used", t.instance())); qs.add(q("gt" + i, "CWAgent", "nvidia_smi_memory_total", t.instance()));
                    qs.add(MetricDataQuery.builder().id("gm" + i).expression("100*gu" + i + "/gt" + i).returnData(true).build()); }
            }
            Instant end = Instant.now(), start = end.minus(Duration.ofMinutes(10)); Map<String, Double> v = new HashMap<>();
            for (int i = 0; i < qs.size(); i += 500)   // 한 번에 500개까지
                for (MetricDataResult r : cw.getMetricData(GetMetricDataRequest.builder().startTime(start).endTime(end).scanBy(ScanBy.TIMESTAMP_DESCENDING).metricDataQueries(qs.subList(i, Math.min(qs.size(), i + 500))).build()).metricDataResults())
                    if (!r.values().isEmpty()) v.put(r.id(), Math.round(r.values().getFirst() * 10) / 10.0);
            LocalDateTime at = LocalDateTime.now(SimSource.KST); List<Server> out = new ArrayList<>();
            for (int i = 0; i < targets.size(); i++) { Target t = targets.get(i); Double c = v.get("c" + i), m = v.get("m" + i), g = v.get("g" + i), gm = v.get("gm" + i), d = v.get("d" + i);
                out.add(new Server(t.id(), t.name(), t.role(), c, m, g, gm, d, ResourceSource.status(c, m, g, d), at)); }
            last = out; error = null;
        } catch (RuntimeException e) { error = e.toString(); log.warn("CloudWatch 지표 읽기 실패: {}", error); }
    }
    @Override public List<Server> servers(LocalDateTime at, int concurrent) { return last; }
    @Override public String mode() { return error == null ? "CloudWatch" : "CloudWatch 읽기 실패"; }
}
