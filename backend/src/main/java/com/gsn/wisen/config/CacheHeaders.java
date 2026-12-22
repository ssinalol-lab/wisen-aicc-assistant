package com.gsn.wisen.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * 화면 캐시 규칙. 업데이트 뒤 브라우저가 예전 index.html 을 써서 없어진 /assets 파일을 찾다가 하얀 화면이 나오는 것을 막는다.
 * index.html·화면 경로 = no-cache (매번 서버에 확인), 파일 이름에 해시가 붙은 /assets/** = 1년 캐시.
 */
@Component
public class CacheHeaders extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String p = req.getRequestURI();
        if (p.startsWith("/assets/")) // 없는 파일(404)은 저장하지 않게: 되돌리기로 같은 이름 파일이 다시 생길 수 있다
            res.setHeader("Cache-Control", !p.contains("..") && new org.springframework.core.io.ClassPathResource("static" + p).exists() ? "public, max-age=31536000, immutable" : "no-store");
        else if (!p.startsWith("/api/") && !p.startsWith("/ws") && !p.startsWith("/engine-api") && !p.startsWith("/v3/") && !p.startsWith("/swagger")) res.setHeader("Cache-Control", "no-cache");
        chain.doFilter(req, res);
    }
}
