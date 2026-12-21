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
 * iframe 허용 범위. 고객사 12/18 질의답변에 따라 AI Assist(/embed)는 CCAP 에서 SSO 로 여는 별도 창으로만 쓰고 iFrame 으로 넣지 않는다.
 * 그래서 모든 화면은 같은 사이트 안에서만 frame 으로 열 수 있다(frame-ancestors 'self').
 * 정책이 바뀌어 iFrame 을 허용할 때만 WISEN_EMBED_FRAME_ANCESTORS 에 CCAP 주소(공백 구분)를 넣는다. 기본: 비움
 */
@Component
public class FrameHeaders extends OncePerRequestFilter {
    @Value("${wisen.embed.frame-ancestors:}") String ancestors;

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String p = req.getRequestURI();
        if (!p.startsWith("/api/") && !p.startsWith("/ws") && !p.startsWith("/engine-api")) {
            boolean embed = p.equals("/embed") || (p.startsWith("/embed/") && !p.startsWith("/embed/demo"));
            res.setHeader("Content-Security-Policy", "frame-ancestors 'self'" + (embed && !ancestors.isBlank() ? " " + ancestors.trim() : ""));
        }
        chain.doFilter(req, res);
    }
}
