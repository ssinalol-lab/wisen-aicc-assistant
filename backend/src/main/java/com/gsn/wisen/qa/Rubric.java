package com.gsn.wisen.qa;

import java.util.List;

/** 평가기준(루브릭). 데모 RUB0(KSQI 콜센터 부문) 기본값을 그대로 쓴다. */
public record Rubric(String id, String name, String std, int version, List<Item> items, Th th) {

    /** m 평가 방식: ipcc, kw_all, kw_any, kw_ban, order, kms, cond, pii · s 범위: all, first, last · k 범위 발화 수 또는 필요 개수. */
    public record Item(String id, String a, String n, int w, String m, String s, int k, String kw, String tip, boolean crit, boolean on) {}

    public record Th(double pass, double review, int conf, double S, double A, double B, double C) {}

    public static Rubric defaults() {
        return new Rubric("default", "기본 루브릭 (KSQI)", "KSQI", 1, List.of(
                new Item("ivr", "수신여건", "연결 대기·IVR 안내", 0, "ipcc", "all", 0, "", "통화 전사가 아니라 WiseN IPCC 통계(응답률·대기시간·포기호)로 따로 산출하는 KSQI 차원입니다.", false, false),
                new Item("greet", "맞이인사", "첫인사 (인사·소속·이름)", 10, "kw_all", "first", 1, "감사합니다|안녕하세요|안녕하십니까\n이지웰|고객센터\n상담사", "“감사합니다. 이지웰 고객센터 상담사 ○○○입니다. 무엇을 도와드릴까요?”처럼 밝은 인사와 소속·이름을 함께 전합니다.", false, true),
                new Item("empathy", "상담태도", "공감·쿠션 표현", 10, "kw_any", "all", 0, "죄송|불편|걱정|그러셨군요|당황|양해|드리겠습니다|해 드리고", "고객 상황을 들은 직후 “많이 불편하셨겠습니다. 바로 확인해 드리겠습니다.”처럼 공감과 처리 의지를 함께 전합니다.", false, true),
                new Item("ban", "상담태도", "금지어·부적절 표현", 10, "kw_ban", "all", 0, "모르겠습니다|제 담당이 아니|규정상 안 됩니다|알아서 하세요|그건 불가능|저도 몰라요", "“담당이 아니다”, “모르겠다” 대신 “정확히 확인해서 안내해 드리겠습니다.”로 바꿔 말합니다.", true, true),
                new Item("verify", "업무처리", "본인 확인", 10, "order", "first", 3, "본인 확인|성함|생년월일", "계정·주문 정보를 보기 전에 “본인 확인을 위해 성함과 생년월일 말씀 부탁드립니다.”로 먼저 확인합니다.", true, true),
                new Item("acc", "업무처리", "정확한 안내 (KMS 일치)", 25, "kms", "all", 0, "", "추천 지식의 근거 문단대로 안내하고, 확실하지 않으면 추측하지 말고 “확인 후 정확히 안내해 드리겠습니다.”로 시간을 확보합니다.", true, true),
                new Item("cond", "업무처리", "핵심 조건 안내 (기간·금액·횟수)", 15, "cond", "all", 2, "", "기간·금액·횟수 같은 조건은 숫자로 정확히 말합니다. 예: “주문완료 후 14일 이내 신청하시면 됩니다.”", false, true),
                new Item("pii", "업무처리", "개인정보 복창 금지", 10, "pii", "all", 0, "", "전화번호·생년월일은 전체를 다시 읽지 말고 “끝자리 6789 맞으실까요?”처럼 일부만 확인합니다.", true, true),
                new Item("close", "종료태도", "추가 문의 확인·끝인사", 10, "kw_all", "last", 2, "궁금하신|다른 문의|추가로\n감사합니다|좋은 하루", "마무리 전에 “더 궁금하신 점 없으신가요?”로 추가 문의를 확인하고 끝인사로 맺습니다.", false, true)),
                new Th(91, 85, 60, 95, 91, 85, 75));
    }

    public String grade(double total) {
        return total >= th.S() ? "S" : total >= th.A() ? "A" : total >= th.B() ? "B" : total >= th.C() ? "C" : "D";
    }
}
