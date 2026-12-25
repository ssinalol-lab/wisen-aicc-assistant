package com.gsn.wisen.dict;

import com.gsn.wisen.engine.Text;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

/** 마이그레이션(V6·V8·V17)의 기본 마스킹 규칙으로 말로 한 번호가 가려지고 평범한 문장은 그대로인지 */
class MaskRuleTest {
    static List<Text.MaskRule> rules;

    @BeforeAll static void load() throws Exception {
        var ds = new JdbcDataSource(); ds.setURL("jdbc:h2:mem:mask;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1");
        var db = new JdbcTemplate(ds);
        for (String f : new String[]{"V6__keyword_mask.sql", "V8__mask_birth_date.sql", "V17__mask_spoken_numbers.sql"})
            db.execute(Files.readString(Path.of("src/main/resources/db/migration", f)));
        rules = db.query("SELECT * FROM mask_rule WHERE active ORDER BY sort_no, id", (r, i) -> new Text.MaskRule(r.getInt("id"), r.getString("name"), Pattern.compile(r.getString("pattern")), r.getString("replacement"), true));
        assertEquals(19, rules.size());
        for (var r : db.queryForList("SELECT * FROM mask_rule")) assertTrue(Text.mask((String) r.get("sample"), rules).count() > 0, (String) r.get("name"));
    }

    private static void eq(String in, String out) { assertEquals(out, Text.mask(in, rules).text(), in); }

    @Test void spokenNumbersAreMasked() {
        eq("카드번호는 1234, 5678, 9012, 3456이에요", "카드번호는 1234-****-****-3456이에요");
        eq("카드번호 일이삼사 오육칠팔 구공일이 삼사오육이요", "카드번호 ********이요");
        eq("제 번호는 공일공 일이삼사 오육칠팔이요", "제 번호는 공일공-****-****이요");
        eq("010, 1234, 5678이요", "010-****-5678이요");
        eq("공일공 1234 5678입니다", "공일공-****-****입니다");
        eq("구십년 삼월 십오일생입니다", "****년 **월 **일생입니다");
        eq("천구백팔십오년 십이월 삼십일일이요", "****년 **월 **일이요");
        eq("900101 다시 1234567입니다", "90****-1******입니다");
        eq("900101에 5234567", "90****-5******");
        eq("주민번호 뒷자리는 1234567이요", "주민번호 뒷자리는 *******이요");
        eq("여권 엠 12345678이요", "여권 엠123*****이요");
        eq("여권번호M12345678", "여권번호M123*****");
        eq("구공공일공일이요", "******이요");
        eq("구공 공일 공일입니다", "******입니다");
        eq("9 0 0 1 0 1 이요", "****** 이요");
        eq("90 01 01이요", "90****이요");
        eq("1990-01-01", "1990****");
        eq("계좌 110 123 456789로 보내 주세요", "계좌 110-****-****로 보내 주세요");
    }

    @Test void knownFormsStayTheSame() {
        eq("010-1234-5678 로 연락 주세요", "010-****-5678 로 연락 주세요");
        eq("주민번호 900101-1234567 이요", "주민번호 90****-1****** 이요");
        eq("사번 A12345 입니다", "사번 A12*** 입니다");
        eq("생년월일 900101 입니다", "생년월일 90**** 입니다");
        eq("면허번호 11-23-456789-01", "면허번호 11-23-******-**");
        eq("생년월일은 1990년 1월 15일입니다", "생년월일은 ****년 **월 **일입니다");
    }

    @Test void plainSentencesStay() {
        for (String t : new String[]{
                "2026년 12월 25일에 주문했어요", "이천이십육년 십이월 이십오일에 주문했어요", "26년 3월 5일 배송이요", "2026-12-22에 결제했어요", "2026.12.22 14:30",
                "삼만 오천 원 결제됐어요", "이십오일까지 된다고 했어요", "일이 있어서 이사를 했는데요", "이 일이 사실이면 오늘 구매 취소할게요", "사이즈가 이 사이즈 이상이면요",
                "포인트 35,000점 중 12,500점 사용", "1,234,567원이에요", "주문 3건, 5개, 2번 확인", "영업일 기준 3~5일", "오 일 이내에 이 일이 되나요",
                "구 일이나 십 일쯤이요", "1588-0000으로 전화하세요", "30, 10, 20개 주문", "이사 이일 삼일 뒤", "계좌로 500, 300, 2000원 들어왔어요"})
            eq(t, t);
    }
}
