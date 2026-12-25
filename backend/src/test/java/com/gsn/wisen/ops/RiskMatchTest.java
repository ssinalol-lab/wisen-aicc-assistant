package com.gsn.wisen.ops;

import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

/** 위험 감지 단어(V14 기본값)로 평범한 말은 걸리지 않고 위험 표현만 걸리는지 */
class RiskMatchTest {
    /** 마이그레이션(V14 이후)의 기본 사전을 차례로 읽는다. 뒤 버전이 앞 버전을 덮는다 (이유 → [단어, 제외]) */
    static Map<String, String[]> rules() throws Exception {
        Map<String, String[]> out = new LinkedHashMap<>();
        try (var files = Files.list(Path.of("src/main/resources/db/migration"))) {
            for (Path f : files.filter(x -> x.getFileName().toString().matches("V\\d+__.*\\.sql")).sorted(java.util.Comparator.comparingInt(x -> Integer.parseInt(x.getFileName().toString().replaceAll("^V(\\d+)__.*", "$1")))).toList()) {
                var m = Pattern.compile("SET keywords = '([^']*)', excludes = '([^']*)' WHERE name = '([^']*)'").matcher(Files.readString(f));
                while (m.find()) out.put(m.group(3), new String[]{m.group(1), m.group(2)});
            }
        }
        assertEquals(5, out.size());
        return out;
    }
    static String which(String text) throws Exception {
        for (var e : rules().entrySet()) if (RiskService.hit(text, e.getValue()[0], e.getValue()[1]) != null) return e.getKey();
        return null;
    }

    @Test void plainSentencesAreNotRisk() throws Exception {
        for (String t : new String[]{
                "앱 업데이트를 했는데 로그인이 안 돼요", "주말에 매장으로 찾아가겠습니다", "택배 기사 내일 온다고 했어요",
                "고소한 견과류 세트 주문했어요", "카드 분실 신고할 번호 알려 주세요", "팀장님이 지난번에 안내해 주셨어요",
                "기사님이 문 앞에 두고 가셨대요", "소비자 가격이 얼마예요?", "시발점이 어디예요?", "주문 취소는 어떻게 하나요",
                "친구 만나 줄래 말래 하다가 늦었어요", "책임자분이 지난번에 처리해 주셨어요", "팀장님이 안내해 주신 대로 했어요"})
            assertNull(which(t), t);
    }

    @Test void riskySentencesAreCaught() throws Exception {
        assertEquals("민원·소송", which("이번에도 안 되면 소비자원에 신고할 거예요"));
        assertEquals("민원·소송", which("언론에 제보하겠습니다"));
        assertEquals("민원·소송", which("변호사 선임해서 소송 걸 거예요"));
        assertEquals("책임자 요구", which("책임자 바꿔 주세요"));
        assertEquals("책임자 요구", which("팀장 연결해 주세요"));
        assertEquals("협박", which("찾아가서 가만 안 둘 거야"));
        assertEquals("성희롱", which("상담사님 목소리가 섹시하네요"));
        assertEquals("성희롱", which("데이트 할래요?"));
        assertEquals("폭언", which("닥쳐요 그냥"));
        assertEquals("폭언", which("시발 진짜 짜증나네"));
        assertEquals("책임자 요구", which("책임자 좀 바꿔 주세요"));
        assertEquals("책임자 요구", which("책임자랑 통화하고 싶어요"));
        assertEquals("책임자 요구", which("팀장님 바꿔 주세요"));
    }
}
