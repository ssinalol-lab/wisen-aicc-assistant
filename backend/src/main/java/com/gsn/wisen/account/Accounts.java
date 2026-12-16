package com.gsn.wisen.account;

import com.gsn.wisen.common.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 사용자·역할별 권한. 첫 기동 때 데모 계정(AGS)과 기본 권한(PDEF)을 DB에 넣고, 이후에는 통합 어드민에서 바꾼다.
 * 운영에서는 발주사 SSO(IF-21) 토큰에서 사용자를 꺼낸다. 지금은 X-User-Id 헤더로 시연 계정을 고른다.
 */
@Service
public class Accounts {
    /** p 취약 습관(시드 통화 생성용), pr 그 습관이 나올 확률. */
    public record Account(String id, String name, String team, String role, List<String> p, double pr, boolean active) {
        public Account(String id, String name, String team, String role, List<String> p, double pr) { this(id, name, team, role, p, pr, true); }
    }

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

    public static final List<String> ROLES = List.of("agent", "lead", "qa", "admin");
    public static final Map<String, String> ROLE_NAME = Map.of("agent", "상담사", "lead", "팀장", "qa", "QA 담당자", "admin", "전체 관리자");
    /** 기능 코드와 이름. 순서대로 화면에 보인다. */
    public static final LinkedHashMap<String, String> FEATURE_NAME = new LinkedHashMap<>();
    static {
        FEATURE_NAME.put("console", "상담 화면"); FEATURE_NAME.put("allqa", "전체 QA 결과 조회"); FEATURE_NAME.put("review", "2차 검수·확정");
        FEATURE_NAME.put("rubric", "평가기준 편집"); FEATURE_NAME.put("coach", "코칭 등록"); FEATURE_NAME.put("km", "지식·상담유형·검색 관리");
        FEATURE_NAME.put("sys", "연동 현황·감사 로그"); FEATURE_NAME.put("users", "사용자·권한 관리");
    }
    public static final List<String> FEATURES = List.copyOf(FEATURE_NAME.keySet());
    private static final Map<String, Set<String>> PDEF = Map.of(
            "agent", Set.of("console"), "lead", Set.of("console", "coach"),
            "qa", Set.of("console", "allqa", "review", "rubric", "coach", "km"),
            "admin", Set.copyOf(FEATURES));

    private final AccountRepos.UserRepo users; private final AccountRepos.RolePermRepo perms;
    private final Map<String, Account> cache = new ConcurrentHashMap<>();
    private final Map<String, Set<String>> permCache = new ConcurrentHashMap<>();
    private final Map<String, Account> seedById = new HashMap<>();

    public Accounts(AccountRepos.UserRepo users, AccountRepos.RolePermRepo perms) {
        this.users = users; this.perms = perms;
        for (Account a : ALL) seedById.put(a.id(), a);
    }

    @Transactional
    public void seedIfEmpty() {
        if (users.count() == 0) for (Account a : ALL) {
            UserEntity u = new UserEntity(); u.id = a.id(); u.name = a.name(); u.team = a.team(); u.role = a.role(); u.active = true; u.createdAt = Instant.now(); u.updatedAt = u.createdAt;
            users.save(u);
        }
        for (String r : ROLES) if (!perms.existsById(r)) {
            RolePermEntity p = new RolePermEntity(); p.role = r; p.features = String.join(",", FEATURES.stream().filter(PDEF.get(r)::contains).toList()); perms.save(p);
        }
        reload();
    }

    public void reload() {
        cache.clear();
        for (UserEntity u : users.findAll()) {
            Account s = seedById.get(u.id);
            cache.put(u.id, new Account(u.id, u.name, u.team, u.role, s == null ? List.of() : s.p(), s == null ? 0 : s.pr(), u.active));
        }
        permCache.clear();
        for (RolePermEntity p : perms.findAll()) permCache.put(p.role, p.features == null || p.features.isBlank() ? Set.of() : new LinkedHashSet<>(Arrays.asList(p.features.split(","))));
    }

    /** 사번 순이 아니라 데모 계정 순서를 먼저, 새로 만든 사용자는 뒤에. */
    public List<Account> all() {
        List<Account> out = new ArrayList<>();
        for (Account a : ALL) if (cache.containsKey(a.id())) out.add(cache.get(a.id()));
        cache.values().stream().filter(a -> !seedById.containsKey(a.id())).sorted(Comparator.comparing(Account::id)).forEach(out::add);
        return out;
    }

    public Optional<Account> byId(String id) { return Optional.ofNullable(id == null ? null : cache.get(id)); }

    public Set<String> features(Account a) { return a == null || !a.active() ? Set.of() : permCache.getOrDefault(a.role(), Set.of()); }

    public Set<String> roleFeatures(String role) { return permCache.getOrDefault(role, Set.of()); }

    /** 현재 요청의 사용자. 없거나 비활성이면 첫 상담사(김하늘)로 본다. */
    public Account me() {
        String id = null;
        var attrs = RequestContextHolder.getRequestAttributes();
        if (attrs instanceof ServletRequestAttributes s) id = s.getRequest().getHeader("X-User-Id");
        Account a = id == null ? null : cache.get(id);
        if (a == null || !a.active()) a = cache.getOrDefault("A1021", ALL.get(0));
        return a;
    }

    public Account require(String feature) {
        Account a = me();
        if (!features(a).contains(feature)) throw ApiException.forbidden();
        return a;
    }

    // ----- 어드민: 사용자·권한 -----
    public record UserInput(String id, String name, String team, String role, Boolean active) {}

    @Transactional
    public Account saveUser(String id, UserInput in, boolean create) {
        if (in.role() != null && !ROLES.contains(in.role())) throw ApiException.bad("역할은 " + ROLES + " 중 하나여야 합니다");
        UserEntity u;
        if (create) {
            String nid = in.id() == null ? "" : in.id().trim();
            if (!nid.matches("[A-Za-z0-9_-]{2,20}")) throw ApiException.bad("사번은 영문·숫자 2~20자로 입력하세요");
            if (users.existsById(nid)) throw ApiException.bad("이미 있는 사번입니다: " + nid);
            if (in.name() == null || in.name().isBlank() || in.role() == null) throw ApiException.bad("이름과 역할은 필수입니다");
            u = new UserEntity(); u.id = nid; u.createdAt = Instant.now(); u.active = true;
        } else {
            u = users.findById(id).orElseThrow(() -> ApiException.notFound("사용자 " + id));
        }
        if (in.name() != null && !in.name().isBlank()) u.name = in.name().trim();
        if (in.team() != null) u.team = in.team().trim();
        if (in.role() != null) u.role = in.role();
        if (in.active() != null) u.active = in.active();
        u.updatedAt = Instant.now();
        users.save(u);
        if (!create) guardAdmins();
        reload();
        return cache.get(u.id);
    }

    @Transactional
    public Set<String> saveRole(String role, List<String> features) {
        if (!ROLES.contains(role)) throw ApiException.notFound("역할 " + role);
        List<String> f = FEATURES.stream().filter(features::contains).toList();
        if ("admin".equals(role) && !f.contains("users")) throw ApiException.bad("전체 관리자에게서 사용자·권한 관리를 뺄 수 없습니다");
        RolePermEntity p = perms.findById(role).orElseGet(() -> { var x = new RolePermEntity(); x.role = role; return x; });
        p.features = String.join(",", f); perms.save(p);
        reload();
        return roleFeatures(role);
    }

    /** 사용자·권한을 관리할 수 있는 활성 사용자가 한 명은 남아야 한다. */
    private void guardAdmins() {
        Set<String> canUsers = new HashSet<>();
        for (RolePermEntity p : perms.findAll()) if (p.features != null && Arrays.asList(p.features.split(",")).contains("users")) canUsers.add(p.role);
        boolean ok = users.findAll().stream().anyMatch(u -> u.active && canUsers.contains(u.role));
        if (!ok) throw ApiException.bad("사용자·권한을 관리할 활성 사용자가 최소 한 명 있어야 합니다");
    }

    public Map<String, Object> view(Account a) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", a.id()); m.put("name", a.name()); m.put("team", a.team()); m.put("role", a.role()); m.put("roleName", ROLE_NAME.get(a.role()));
        m.put("active", a.active()); m.put("features", features(a));
        return m;
    }
}
