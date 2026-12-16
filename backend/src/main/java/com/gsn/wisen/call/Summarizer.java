package com.gsn.wisen.call;

import com.gsn.wisen.engine.Model.*;
import com.gsn.wisen.engine.SearchEngine;
import com.gsn.wisen.engine.Text;
import com.gsn.wisen.llm.LlmGateway;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

import java.util.*;
import java.util.regex.Pattern;

/** AI Summary: sLLM 이 켜져 있으면 sLLM 요약, 아니면 데모의 규칙 기반 정형 요약(문의·처리·결과). */
@Component
public class Summarizer {
    private static final Pattern ACT = Pattern.compile("안내|확인|초기화|진행|취소|등록|지급|변경|접수|연락");
    private static final Pattern FOLLOW = Pattern.compile("연락드리|이관|재안내");
    private final SearchEngine engine; private final LlmGateway llm;

    public Summarizer(SearchEngine engine, LlmGateway llm) { this.engine = engine; this.llm = llm; }

    public record Summary(String inquiry, String action, String result, Map<String, String> consultType, List<String> keywords, List<Integer> recommendedKms, String by) {}

    static String cut(String s) {
        s = s.replaceFirst("^(불편을 드려 죄송합니다\\.|확인 감사합니다\\.|확인되었습니다\\.)\\s*", "");
        StringBuilder o = new StringBuilder();
        for (String x : s.split("(?<=[.?!])\\s")) { if (!o.isEmpty()) o.append(' '); o.append(x); if (o.length() >= 24) break; }
        String r = o.toString().replaceAll("\\s+", " ");
        return r.length() > 110 ? r.substring(0, 110) : r;
    }

    public Summary summarize(List<Line> lines, List<Hit> rs, List<Intent> it) { return summarize(lines, rs, it, true); }

    /** useLlm=false 면 규칙 요약만 (내장 AI 엔진·대체 경로용). */
    public Summary summarize(List<Line> lines, List<Hit> rs, List<Intent> it, boolean useLlm) {
        List<Line> body = lines.stream().filter(l -> !Text.isMeta(l.t())).toList();
        List<String> c = body.stream().filter(l -> "c".equals(l.r())).map(l -> Text.mask(l.t()).text()).toList();
        List<String> a = body.stream().filter(l -> "a".equals(l.r())).map(l -> Text.mask(l.t()).text()).toList();
        Intent i0 = it.isEmpty() ? null : it.get(0); Doc d = rs.isEmpty() ? null : rs.get(0).d();
        Map<String, String> type = i0 == null ? null : Map.of("code", i0.t().c(), "large", i0.t().l(), "middle", i0.t().m(), "small", i0.t().s());
        List<String> kw = engine.terms(String.join(" ", body.stream().map(Line::t).toList()));
        List<Integer> rec = rs.stream().limit(3).map(h -> h.d().n()).toList();

        if (useLlm && llm.enabled()) {
            StringBuilder p = new StringBuilder("아래 상담 전사를 문의 내용, 처리 내용, 상담 결과로 각각 한두 문장씩 요약하세요. 개인정보는 이미 가려져 있습니다.\n");
            p.append("JSON 으로만 답하세요: {\"inquiry\":\"...\",\"action\":\"...\",\"result\":\"...\"}\n\n");
            if (i0 != null) p.append("상담유형: ").append(i0.t().l()).append(" > ").append(i0.t().m()).append(" > ").append(i0.t().s()).append('\n');
            if (d != null) p.append("근거 지식: #").append(d.n()).append(' ').append(d.t()).append('\n');
            for (Line l : lines) p.append("c".equals(l.r()) ? "고객: " : "상담사: ").append(Text.mask(l.t()).text()).append('\n');
            JsonNode j = llm.chatJson("summary", "당신은 콜센터 상담 이력 작성 도우미입니다.", p.toString());
            if (j != null && j.hasNonNull("inquiry"))
                return new Summary(j.path("inquiry").asText(), j.path("action").asText(), j.path("result").asText(), type, kw, rec, "sllm");
        }
        String inq = (i0 != null ? i0.t().m() + " · " + i0.t().s() : d != null ? d.t() : "") + (c.isEmpty() ? "" : " — 고객: \"" + cut(c.get(0)) + "\"");
        String act = String.join(" → ", a.stream().filter(t -> ACT.matcher(t).find()).map(Summarizer::cut).toList());
        String fol = a.stream().anyMatch(t -> FOLLOW.matcher(t).find()) ? "후속 연락 필요" : "후속 조치 없음";
        String res = (a.isEmpty() ? "" : cut(a.get(a.size() - 1))) + " (" + fol + ")";
        return new Summary(inq, act, res, type, kw, rec, "rule");
    }
}
