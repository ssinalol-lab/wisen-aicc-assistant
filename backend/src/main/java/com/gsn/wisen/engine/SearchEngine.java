package com.gsn.wisen.engine;

import com.gsn.wisen.engine.Model.*;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.regex.Pattern;

/**
 * 데모의 하이브리드 검색 엔진(BM25 키워드 + 문자 n-gram 해시 벡터)을 서버로 옮긴 것.
 * 운영에서는 벡터 부분을 임베딩 서버(IF-19) + pgvector 로 바꾼다. 점수 결합 방식은 같다.
 */
@Component
public class SearchEngine {
    public static final int H = 4096;
    private static final Set<String> STOP = Set.of("문의 방법 관련 가이드 처리 기준 확인 안내 가능 여부 어떻게 있나요 하나요 되나요 언제 무엇 경우 고객 기타 상담 내역 서비스 변경 수단 이용 지연 신청 현황 알림 상담사 시스템 불만 사이트 이미지 제휴 수량 정보 컨텐츠".split(" "));
    private static final String[] EXTRA = "오류 소멸 연동 유효기간 패널티 경찰청 기본배송지 재입고 장바구니 상품평 적립 지급 배송완료 비밀번호 로그인 본인인증 잠김 오류횟수 초기화 출고지연 적립금 제도마감 포인트 환불 취소 반품 교환 배송비 미수령 분실 택배 할인쿠폰 쿠폰 수련원 이용정지 이지웰페이 결제비밀번호 휴대폰결제 환불대기 계좌 H.Point 복합결제 브랜드몰 복지몰 복지SHOP 앱 사번 불량 주문제작 계정".split(" ");
    private static final Pattern CHUNK_SPLIT = Pattern.compile("\\n\\s*\\n|(?=\\[답변가이드\\])|(?=\\[상담\\s?TIP\\])|(?=📌)", Pattern.CASE_INSENSITIVE);

    private record DocTf(Doc d, Map<String, Double> tf, double len) {}
    private record Chunk(Doc d, String txt, int[] k, float[] v) {}
    public record Stats(int docs, int chunks, int vocab, int dims, int used, long builtAtMillis, long buildMs) {}

    private volatile Index idx;

    private static final class Index {
        List<Doc> docs; Map<Integer, Doc> byN; Map<String, TypeCode> byC; List<TypeCode> types;
        List<DocTf> tfs; Map<String, Integer> df; double avg; List<Chunk> chunks; float[] cidf;
        List<Syn> syn; List<String> terms; Map<String, String> termSrc; List<String> excluded; Settings settings; Map<Integer, Integer> feedback; Stats stats;
    }
    private record Syn(Pattern re, String to) {}

    public synchronized Stats rebuild(List<Doc> docs, List<TypeCode> types, Settings settings, Map<Integer, Integer> feedback) {
        long t0 = System.currentTimeMillis();
        Index x = new Index();
        x.docs = List.copyOf(docs); x.types = List.copyOf(types); x.settings = settings; x.feedback = Map.copyOf(feedback);
        x.byN = new HashMap<>(); for (Doc d : docs) x.byN.put(d.n(), d);
        x.byC = new HashMap<>(); for (TypeCode t : types) x.byC.put(t.c(), t);
        List<Text.Syn> syns = new ArrayList<>(Text.BASE_SYN); syns.addAll(Text.userSyn(settings.syn()));
        x.syn = syns.stream().map(s -> new Syn(s.re(), s.to())).toList();
        buildTerms(x, types, docs, settings);
        x.tfs = new ArrayList<>(); x.df = new HashMap<>(); x.chunks = new ArrayList<>();
        List<Map<Integer, Integer>> grams = new ArrayList<>();
        List<Chunk> raw = new ArrayList<>();
        for (Doc d : docs) {
            Map<String, Double> tf = new HashMap<>();
            for (String t : Text.toks(d.t(), syns)) tf.merge(t, 3.0, Double::sum);
            for (String t : Text.toks(d.p().replace(">", " "), syns)) tf.merge(t, 2.0, Double::sum);
            for (String t : Text.toks(d.a(), syns)) tf.merge(t, 1.0, Double::sum);
            double len = tf.values().stream().mapToDouble(Double::doubleValue).sum();
            x.tfs.add(new DocTf(d, tf, len));
            for (String t : tf.keySet()) x.df.merge(t, 1, Integer::sum);
            for (String c : chunkify(d)) { raw.add(new Chunk(d, c, null, null)); grams.add(grams(d.t() + " " + c, syns)); }
        }
        float[] cdf = new float[H];
        for (Map<Integer, Integer> g : grams) for (int k : g.keySet()) cdf[k]++;
        x.cidf = new float[H];
        int used = 0;
        for (int i = 0; i < H; i++) { x.cidf[i] = cdf[i] > 0 ? (float) Math.log(1 + raw.size() / cdf[i]) : 0; if (cdf[i] > 0) used++; }
        for (int i = 0; i < raw.size(); i++) {
            Map<Integer, Integer> g = grams.get(i);
            int[] ks = new int[g.size()]; float[] vs = new float[g.size()]; int j = 0; double nn = 0;
            for (var e : g.entrySet()) { double w = (1 + Math.log(e.getValue())) * x.cidf[e.getKey()]; ks[j] = e.getKey(); vs[j++] = (float) w; nn += w * w; }
            nn = Math.sqrt(nn); if (nn == 0) nn = 1;
            for (int q = 0; q < vs.length; q++) vs[q] /= (float) nn;
            x.chunks.add(new Chunk(raw.get(i).d(), raw.get(i).txt(), ks, vs));
        }
        x.avg = x.tfs.stream().mapToDouble(DocTf::len).sum() / Math.max(1, x.tfs.size());
        x.stats = new Stats(docs.size(), x.chunks.size(), x.df.size(), H, used, System.currentTimeMillis(), System.currentTimeMillis() - t0);
        idx = x;
        return x.stats;
    }

    public Stats stats() { return idx == null ? null : idx.stats; }
    public List<Doc> docs() { return idx.docs; }
    public Doc doc(int n) { return idx.byN.get(n); }
    public TypeCode type(String c) { return idx.byC.get(c); }
    public int typeCount() { return idx == null ? 0 : idx.types.size(); }
    public Settings settings() { return idx.settings; }

    private List<Text.Syn> syns() { return idx.syn.stream().map(s -> new Text.Syn(s.re(), s.to())).toList(); }
    public List<String> toks(String s) { return Text.toks(s, syns()); }
    public String norm(String s) { return Text.norm(s, syns()); }

    /** 업무용어 = 상담유형 이름 + KMS 제목 [말머리] (제외어 빼고) + 등록 업무용어(키워드 관리). source: type · kms · user */
    private void buildTerms(Index x, List<TypeCode> types, List<Doc> docs, Settings st) {
        Set<String> stop = new HashSet<>();
        if (st.stops() == null) stop.addAll(STOP); else for (String w : st.stops().split("[\\n,]")) { w = w.trim(); if (!w.isEmpty()) stop.add(w); }
        LinkedHashMap<String, String> s = new LinkedHashMap<>(); LinkedHashSet<String> ex = new LinkedHashSet<>();
        for (TypeCode t : types) for (String v : List.of(t.l(), t.m(), t.s())) for (String w : v.split("[/ ()]"))
            if (w.length() >= 2) { if (stop.contains(w) || w.endsWith("문의")) ex.add(w); else s.putIfAbsent(w, "type"); }
        var br = Pattern.compile("\\[([^\\]]+)\\]");
        for (Doc d : docs) { var m = br.matcher(d.t()); while (m.find()) for (String w : m.group(1).split("[/ ,]")) if (w.length() >= 2) { if (stop.contains(w)) ex.add(w); else s.putIfAbsent(w, "kms"); } }
        if (st.stops() == null) for (String w : EXTRA) s.putIfAbsent(w, "user");
        if (st.terms() != null) for (String w : st.terms().split("[\\n,]")) { w = w.trim(); if (!w.isEmpty()) s.putIfAbsent(w, "user"); }
        ex.removeAll(s.keySet());
        x.termSrc = Collections.unmodifiableMap(s); x.terms = new ArrayList<>(s.keySet()); x.excluded = new ArrayList<>(ex);
    }

    /** 키워드 관리 화면: 지금 적용 중인 업무용어와 출처, 제외어 때문에 빠진 자동 추출 후보. */
    public Map<String, String> termSources() { return idx == null ? Map.of() : idx.termSrc; }
    public List<String> excludedTerms() { return idx == null ? List.of() : idx.excluded; }

    public List<String> chunkify(Doc d) {
        List<String> parts = new ArrayList<>();
        for (String p : CHUNK_SPLIT.split(d.a())) { p = p.trim(); if (!p.isEmpty()) parts.add(p); }
        List<String> out = new ArrayList<>();
        String cur = "";
        for (String p : parts) { cur = cur.isEmpty() ? p : cur + "\n" + p; if (cur.length() >= 80) { pushChunk(out, cur); cur = ""; } }
        if (!cur.isEmpty()) pushChunk(out, cur);
        return out.isEmpty() ? List.of(d.t()) : out;
    }

    private static void pushChunk(List<String> out, String x) {
        if (x.length() <= 450) { out.add(x); return; }
        StringBuilder b = new StringBuilder();
        for (String l : x.split("\n", -1)) {
            if (b.length() + l.length() > 450 && !b.isEmpty()) { out.add(b.toString().trim()); b.setLength(0); }
            b.append(l).append('\n');
        }
        if (!b.toString().trim().isEmpty()) out.add(b.toString().trim());
    }

    static int fnv(String s) {
        int h = (int) 2166136261L;
        for (int i = 0; i < s.length(); i++) { h ^= s.charAt(i); h *= 16777619; }
        return (int) (Integer.toUnsignedLong(h) % H);
    }

    private static Map<Integer, Integer> grams(String s, List<Text.Syn> syns) {
        Map<Integer, Integer> m = new HashMap<>();
        for (String w : Text.words(Text.norm(s, syns)))
            for (int n = 2; n <= 3; n++) for (int i = 0; i + n <= w.length(); i++) m.merge(fnv(w.substring(i, i + n) + "|" + n), 1, Integer::sum);
        return m;
    }

    public double idf(String t) {
        Index x = idx; int f = x.df.getOrDefault(t, 0); int N = x.tfs.size();
        return Math.log(1 + (N - f + .5) / (f + .5));
    }

    private double boost(int n) { return 1 + Math.max(-.6, Math.min(.6, .15 * idx.feedback.getOrDefault(n, 0))); }

    private float[] queryVec(String text, double[] nnOut) {
        Index x = idx; float[] qv = new float[H]; double nn = 0;
        for (var e : grams(text, syns()).entrySet()) { double w = (1 + Math.log(e.getValue())) * x.cidf[e.getKey()]; qv[e.getKey()] = (float) w; nn += w * w; }
        nnOut[0] = Math.sqrt(nn) == 0 ? 1 : Math.sqrt(nn);
        return qv;
    }

    /** 데모 bm25(): 키워드 BM25 와 조각 벡터 코사인을 alpha 로 섞고, 추천 피드백 가중치를 곱한다. */
    public List<Hit> search(Map<String, Double> q, String text) {
        Index x = idx; if (x == null) return List.of();
        Map<Integer, Double> bm = new HashMap<>();
        for (DocTf dt : x.tfs) {
            double s = 0;
            for (var e : q.entrySet()) { Double f = dt.tf().get(e.getKey()); if (f == null) continue; s += e.getValue() * idf(e.getKey()) * f * 2.2 / (f + 1.2 * (.25 + .75 * dt.len() / x.avg)); }
            if (s > 0) bm.put(dt.d().n(), s);
        }
        String qt = text == null || text.isBlank() ? String.join(" ", q.keySet()) : text;
        double[] nn = new double[1]; float[] qv = queryVec(qt, nn);
        Map<Integer, double[]> vc = new HashMap<>(); Map<Integer, String> vch = new HashMap<>();
        for (Chunk c : x.chunks) {
            double s = 0; for (int i = 0; i < c.k().length; i++) s += qv[c.k()[i]] * c.v()[i]; s /= nn[0];
            double[] p = vc.get(c.d().n());
            if (p == null || s > p[0]) { vc.put(c.d().n(), new double[]{s}); vch.put(c.d().n(), c.txt()); }
        }
        double mx = Math.max(1e-9, bm.values().stream().mapToDouble(Double::doubleValue).max().orElse(0));
        double a = x.settings.alpha();
        List<Hit> out = new ArrayList<>();
        for (Doc d : x.docs) {
            double b = bm.getOrDefault(d.n(), 0.0) / mx; double cos = vc.containsKey(d.n()) ? vc.get(d.n())[0] : 0;
            double s = (a * b + (1 - a) * cos) * boost(d.n());
            if (s >= x.settings.minS()) out.add(new Hit(d, s, b, cos, vch.getOrDefault(d.n(), "")));
        }
        out.sort((p1, p2) -> Double.compare(p2.s(), p1.s()));
        return out;
    }

    public Map<String, Double> qOf(List<Line> lines) {
        Map<String, Double> q = new LinkedHashMap<>();
        for (Line l : lines) { if (Text.isMeta(l.t())) continue; for (String t : toks(l.t())) q.merge(t, "c".equals(l.r()) ? 1.0 : .6, Double::sum); }
        return q;
    }

    public Map<String, Double> qOfText(String v) {
        Map<String, Double> q = new LinkedHashMap<>(); for (String t : toks(v)) q.merge(t, 1.0, Double::sum); return q;
    }

    public String qTx(List<Line> lines) {
        return String.join(" ", lines.stream().filter(l -> !Text.isMeta(l.t())).map(Line::t).toList());
    }

    /** 데모 terms(): 업무용어 사전에서 발화에 나온 용어(다른 용어에 포함되는 짧은 것은 뺌), 최대 8개. */
    public List<String> terms(String text) {
        String n = norm(text);
        List<String> ks = new ArrayList<>(new LinkedHashSet<>(idx.terms.stream().filter(w -> n.contains(w.toLowerCase(Locale.ROOT))).toList()));
        return ks.stream().filter(w -> ks.stream().noneMatch(o -> !o.equals(w) && o.toLowerCase(Locale.ROOT).contains(w.toLowerCase(Locale.ROOT)))).limit(8).toList();
    }

    /** 데모 intent(): 상위 8개 지식의 유형 점수(점수 제곱 합)에 고객 발화의 대·중·소분류 단어 일치를 곱한다. */
    public List<Intent> intent(List<Hit> rs, List<Line> lines) {
        String tx = norm(String.join(" ", lines.stream().filter(l -> "c".equals(l.r())).map(Line::t).toList()));
        Map<String, Double> sc = new LinkedHashMap<>();
        for (Hit r : rs.subList(0, Math.min(8, rs.size()))) { if (r.d().c() == null || r.d().c().isEmpty()) continue; sc.merge(r.d().c(), r.s() * r.s(), Double::sum); }
        for (var e : sc.entrySet()) {
            TypeCode y = idx.byC.get(e.getKey()); if (y == null) continue;
            long hit = 0;
            for (String part : List.of(y.l(), y.m(), y.s())) for (String w : part.split("[/ ]")) if (w.length() > 1 && tx.contains(w.toLowerCase(Locale.ROOT))) hit++;
            e.setValue(e.getValue() * (1 + .6 * hit));
        }
        List<Map.Entry<String, Double>> ar = new ArrayList<>(sc.entrySet()); ar.sort((p1, p2) -> Double.compare(p2.getValue(), p1.getValue()));
        double tot = ar.stream().limit(3).mapToDouble(Map.Entry::getValue).sum(); if (tot == 0) tot = 1;
        List<Intent> out = new ArrayList<>();
        for (var e : ar.subList(0, Math.min(2, ar.size()))) { TypeCode t = idx.byC.get(e.getKey()); if (t != null) out.add(new Intent(t, (int) Math.round(100 * e.getValue() / tot))); }
        return out;
    }

    /** 데모 simDoc(): 문장과 특정 지식 조각들의 최대 코사인. */
    public double[] simDocScore(String text, int n, String[] chOut) {
        double[] nn = new double[1]; float[] qv = queryVec(text, nn); double best = 0; String ch = "";
        for (Chunk c : idx.chunks) { if (c.d().n() != n) continue; double s = 0; for (int i = 0; i < c.k().length; i++) s += qv[c.k()[i]] * c.v()[i]; s /= nn[0]; if (s > best) { best = s; ch = c.txt(); } }
        if (chOut != null) chOut[0] = ch;
        return new double[]{best};
    }

    /** 데모 evid(): 근거 문단(질의 단어 idf 합이 가장 큰 줄), 260자 제한. */
    public String evidence(Hit r, Map<String, Double> q) {
        String src = r.ch() == null || r.ch().isEmpty() ? r.d().a() : r.ch();
        String b = ""; double bs = -1; int i = 0;
        for (String p : src.split("\n")) {
            p = p.trim(); if (p.length() <= 12) continue;
            double s = 0; for (String t : new LinkedHashSet<>(toks(p))) if (q.containsKey(t)) s += idf(t);
            s *= (i == 0 ? 1.5 : 1) * Math.min(1, p.length() / 40.0); i++;
            if (s > bs) { bs = s; b = p; }
        }
        String p = b.isEmpty() ? (r.ch() == null ? "" : r.ch()) : b;
        return p.length() > 260 ? p.substring(0, 260) + "…" : p;
    }

    /** 데모 nba(): 다음 할 일 한 줄. */
    public String nba(Doc d, List<Line> lines) {
        String a = d.a();
        if (!lines.isEmpty() && lines.stream().noneMatch(l -> "a".equals(l.r()) && (l.t().contains("본인 확인") || l.t().contains("성함")))) return "본인 확인부터 진행하세요.";
        if ((a.contains("추가정보") || a.contains("사번")) && lines.stream().noneMatch(l -> l.t().contains("사번") || l.t().contains("추가 확인"))) return "추가정보 1개 이상(생년월일·사번 등) 확인 후 처리하세요.";
        List<String> s = Text.steps(a);
        if (Pattern.compile("VOC\\s?이관").matcher(a).find()) return (s.isEmpty() ? "" : s.get(0) + " · ") + "처리가 어려우면 담당부서 VOC 이관(사유 기재).";
        return s.isEmpty() ? Text.lead(a).split("\n")[0] : s.get(0);
    }
}
