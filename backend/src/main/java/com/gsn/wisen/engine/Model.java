package com.gsn.wisen.engine;

import java.util.List;

/** 엔진이 쓰는 불변 데이터 형식. */
public final class Model {
    private Model() {}

    /** 상담지식: n 번호, t 제목, a 답변, p 유형 경로, c 소분류 코드, ch 채널, x 상충 메모, d 기준일, dup 제목 중복 번호, src 원본·수정·신규. */
    public record Doc(int n, String t, String a, String p, String c, String ch, String x, String d, List<Integer> dup, String src, String k) {
        public boolean faq() { return "faq".equals(k); }
    }

    public record TypeCode(String c, String l, String m, String s) {}

    public record Line(String r, String t) {}

    /** terms: 등록 업무용어(줄바꿈·쉼표), stops: 자동 추출 제외어. null 이면 코드 기본값 */
    public record Settings(double alpha, int topk, double minS, String syn, String terms, String stops) {
        public Settings(double alpha, int topk, double minS, String syn, String terms) { this(alpha, topk, minS, syn, terms, null); }
        public static Settings defaults() { return new Settings(.5, 3, .12, "", "", null); }
    }

    /** 검색 결과: s 최종, bm 키워드(정규화), cos 벡터, ch 가장 가까운 조각. */
    public record Hit(Doc d, double s, double bm, double cos, String ch) {}

    public record Intent(TypeCode t, int p) {}
}
