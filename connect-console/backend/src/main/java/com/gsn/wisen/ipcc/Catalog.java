package com.gsn.wisen.ipcc;

import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** 표준 지표 정의서 (catalog.json). 대시보드·통계·보고서·내려받기가 모두 이 산식 하나를 쓴다. */
@Component
public class Catalog {
    public record Dim(String key, String name, String group, boolean state, boolean time) {}
    public record Metric(String key, String name, String unit, List<String> num, List<String> den, double scale, int dec, String agg) {}

    public final JsonNode json;
    public final Map<String, Dim> dims = new LinkedHashMap<>();
    public final Map<String, Metric> metrics = new LinkedHashMap<>();
    public final Set<String> stateMeasures = new HashSet<>();

    public Catalog(ObjectMapper om) throws Exception {
        try (var in = new ClassPathResource("catalog.json").getInputStream()) { json = om.readTree(in); }
        for (JsonNode d : json.get("dims")) dims.put(d.get("key").asString(), new Dim(d.get("key").asString(), d.get("name").asString(), d.get("group").asString(), d.get("state").asBoolean(), d.get("time").asBoolean()));
        for (JsonNode m : json.get("metrics")) metrics.put(m.get("key").asString(), new Metric(m.get("key").asString(), m.get("name").asString(), m.get("unit").asString(), strings(m.get("num")), strings(m.get("den")), m.get("scale").asDouble(), m.get("dec").asInt(), m.get("agg").asString()));
        stateMeasures.addAll(strings(json.get("stateMeasures")));
    }
    static List<String> strings(JsonNode a) { List<String> l = new ArrayList<>(); a.forEach(x -> l.add(x.asString())); return l; }
    /** 더하지 않고 큰 값을 고르는 측정값 (최장 대기시간 등) */
    public boolean maxMeasure(String measure) { return metrics.values().stream().anyMatch(m -> m.agg().equals("max") && m.num().contains(measure)); }
    public String label(String dim, String key) {
        if (key == null) return json.at("/labels/none/" + dim).asString("미지정");
        return json.at("/labels/" + dim + "/" + key).asString(key);
    }
}
