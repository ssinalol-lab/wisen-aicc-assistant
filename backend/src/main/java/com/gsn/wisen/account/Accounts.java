package com.gsn.wisen.account;

import com.gsn.wisen.common.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.*;

/**
 * 시연용 계정·역할별 권한 (데모 AGS·PDEF 그대로).
 * 운영에서는 발주사 SSO(IF-21) 토큰에서 사용자와 역할을 꺼낸다. 지금은 X-User-Id 헤더로 시연 계정을 고른다.
 */
@Service
public class Accounts {
    /** p 취약 습관(시드 통화 생성용), pr 그 습관이 나올 확률. */
    public record Account(String id, String name, String team, String role, List<String> p, double pr) {}

    public static final List<Account> ALL = List.of(
            new Account("A1021", "김하늘", "복지몰 1팀", "agent", List.of("noEmpathy", "noClose"), .3),
            new Account("A1034", "박서준", "복지몰 1팀", "agent", List.of("noVerify", "pii"), .42),
            new Account("A1047", "이수민", "복지몰 2팀", "agent", List.of("dropCond", "noClose"), .45),
            new Account("A1052", "최유진", "복지몰 2팀", "agent", List.of("ban", "noGreet"), .4),
            new Account("A1060", "정다온", "수련원·여가", "agent", List.of("vague", "dropCond"), .42),
            new Account("A1023", "오지훈", "복지몰 1팀", "agent", List.of("noClose", "dropCond"), .35),
            new Account("A1028", "윤가은", "복지몰 1팀", "agent", List.of("noEmpathy"), .25),
            new Account("A1039", "장현우", "복지몰 1팀", "agent", List.of("ban", "vague"), .38),
            new Account("A1049", "한예린", "복지몰 2팀", "agent", List.of("noGreet", "noEmpathy"), .36),
            new Account("A1055", "송민재", "복지몰 2팀", "agent", List.of("pii", "noVerify"), .33),
            new Account("A1058", "강보람", "복지몰 2팀", "agent", List.of("dropCond"), .28),
            new Account("A1062", "임채원", "수련원·여가", "agent", List.of("noClose", "noGreet"), .4),
            new Account("A1066", "조승현", "수련원·여가", "agent", List.of("vague", "ban"), .35),
            new Account("A1069", "백소윤", "수련원·여가", "agent", List.of("noEmpathy", "dropCond"), .3),
            new Account("L1001", "김도윤", "복지몰 1팀", "lead", List.of(), 0),
            new Account("L1002", "이서연", "복지몰 2팀", "lead", List.of(), 0),
            new Account("L1003", "최민호", "수련원·여가", "lead", List.of(), 0),
            new Account("M0101", "한지수", "QA 파트", "qa", List.of(), 0),
            new Account("S0001", "박정우", "센터 운영관리", "admin", List.of(), 0));

    public static final Map<String, String> ROLE_NAME = Map.of("agent", "상담사", "lead", "팀장", "qa", "QA 담당자", "admin", "전체 관리자");
    public static final List<String> FEATURES = List.of("console", "allqa", "review", "rubric", "km", "sys");
    private static final Map<String, Set<String>> PDEF = Map.of(
            "agent", Set.of("console"), "lead", Set.of("console"),
            "qa", Set.of("console", "allqa", "review", "rubric", "km"),
            "admin", Set.copyOf(FEATURES));

    public Optional<Account> byId(String id) { return ALL.stream().filter(a -> a.id().equals(id)).findFirst(); }

    public Set<String> features(Account a) { return PDEF.getOrDefault(a.role(), Set.of()); }

    /** 현재 요청의 사용자. 없으면 첫 상담사(김하늘)로 본다. */
    public Account me() {
        String id = null;
        var attrs = RequestContextHolder.getRequestAttributes();
        if (attrs instanceof ServletRequestAttributes s) id = s.getRequest().getHeader("X-User-Id");
        return id == null ? ALL.get(0) : byId(id).orElse(ALL.get(0));
    }

    public Account require(String feature) {
        Account a = me();
        if (!features(a).contains(feature)) throw ApiException.forbidden();
        return a;
    }
}
