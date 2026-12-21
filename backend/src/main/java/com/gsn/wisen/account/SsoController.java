package com.gsn.wisen.account;

import com.gsn.wisen.common.ApiException;
import com.gsn.wisen.common.Audit;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.*;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 별도 창 AI Assist 의 SSO 연동 (고객사 12/18 답변: iFrame 불가, SSO 기반 URL 호출·재로그인 없이).
 * CCAP(또는 통합 어드민)가 로그인한 사용자로 일회용 티켓을 받아 AI Assist 창 주소(?sso=)에 붙이고,
 * 창은 티켓을 사용자로 바꿔 그대로 이어서 쓴다. 티켓은 60초 안에 한 번만 쓸 수 있다.
 * 운영: 통합 플랫폼 SSO(SAML 2.0 + AD)의 사용자·권한을 그대로 쓰고, 이 티켓 단계는 IdP 세션으로 대신한다.
 */
@Tag(name = "계정")
@RestController
@RequestMapping("/api/v1/auth")
public class SsoController {
    private static final long TTL_MS = 60_000;
    private final Accounts acc; private final Audit audit;
    private final byte[] key = new byte[32];
    private final Set<String> used = ConcurrentHashMap.newKeySet();

    public SsoController(Accounts acc, Audit audit) { this.acc = acc; this.audit = audit; new SecureRandom().nextBytes(key); }

    @Operation(summary = "AI Assist 창용 일회용 SSO 티켓 발급 (60초, 1회)", description = "권한: 로그인")
    @PostMapping("/sso-ticket")
    public Map<String, Object> ticket() {
        var me = acc.me();
        long exp = System.currentTimeMillis() + TTL_MS;
        String body = me.id() + "." + exp + "." + Long.toHexString(new SecureRandom().nextLong());
        String t = b64(body.getBytes(StandardCharsets.UTF_8)) + "." + b64(sign(body));
        return Map.of("ticket", t, "expiresInSec", TTL_MS / 1000, "userId", me.id());
    }

    public record ExchangeInput(String ticket) {}

    @Operation(summary = "SSO 티켓을 사용자로 교환 (AI Assist 창이 재로그인 없이 시작)", description = "권한: 없음 (티켓 서명·만료·1회 사용 확인)")
    @PostMapping("/sso")
    public Map<String, Object> exchange(@RequestBody ExchangeInput in) {
        String t = in == null ? null : in.ticket();
        if (t == null || !t.contains(".")) throw ApiException.bad("SSO 티켓이 없습니다");
        String[] p = t.split("\\.", 2);
        String body; try { body = new String(Base64.getUrlDecoder().decode(p[0]), StandardCharsets.UTF_8); } catch (Exception e) { throw ApiException.bad("SSO 티켓을 읽지 못했습니다"); }
        byte[] sig; try { sig = Base64.getUrlDecoder().decode(p[1]); } catch (Exception e) { throw ApiException.bad("SSO 티켓을 읽지 못했습니다"); }
        if (!MessageDigest.isEqual(sig, sign(body))) throw ApiException.forbidden();
        String[] f = body.split("\\.");
        if (f.length != 3 || Long.parseLong(f[1]) < System.currentTimeMillis()) throw ApiException.bad("SSO 티켓이 만료되었습니다. CCAP 에서 AI Assist 를 다시 여세요");
        if (!used.add(f[2])) throw ApiException.bad("이미 사용한 SSO 티켓입니다");
        var a = acc.byId(f[0]).filter(Accounts.Account::active).orElseThrow(ApiException::forbidden);
        audit.log(a.id(), "sso", "AI Assist 창 SSO 로그인");
        return Map.of("userId", a.id(), "name", a.name(), "team", a.team(), "role", a.role());
    }

    private byte[] sign(String s) {
        try { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); return m.doFinal(s.getBytes(StandardCharsets.UTF_8)); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
    private static String b64(byte[] b) { return Base64.getUrlEncoder().withoutPadding().encodeToString(b); }
}
