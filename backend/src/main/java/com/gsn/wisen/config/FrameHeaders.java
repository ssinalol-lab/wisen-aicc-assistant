package com.gsn.wisen.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * iframe 허용 범위. /embed(CCAP 안에 넣는 AI Assist)는 CCAP 주소에서만, 나머지 화면은 같은 사이트에서만 iframe 으로 열 수 있다.
 * WISEN_EMBED_FRAME_ANCESTORS 로 CCAP 주소(공백 구분)를 바꾼다. 기본: https://ccap.ezwel.com
 */
@Component
public class FrameHeaders extends OncePerRequestFilter {
    @Value("${wisen.embed.frame-ancestors:https://ccap.ezwel.com}") String ancestors;

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String p = req.getRequestURI();
        if (!p.startsWith("/api/") && !p.startsWith("/ws") && !p.startsWith("/engine-api")) {
            boolean embed = p.equals("/embed") || (p.startsWith("/embed/") && !p.startsWith("/embed/demo"));
            res.setHeader("Content-Security-Policy", "frame-ancestors 'self'" + (embed ? " " + ancestors : ""));
        }
        chain.doFilter(req, res);
    }
}
