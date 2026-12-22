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
        if (p.startsWith("/assets/")) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        else if (!p.startsWith("/api/") && !p.startsWith("/ws") && !p.startsWith("/engine-api") && !p.startsWith("/v3/") && !p.startsWith("/swagger")) res.setHeader("Cache-Control", "no-cache");
        chain.doFilter(req, res);
    }
}
