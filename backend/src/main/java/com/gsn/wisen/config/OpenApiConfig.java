package com.gsn.wisen.config;

import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** OpenAPI 문서 정보. 화면: /swagger-ui.html, 원본: /v3/api-docs/app, /v3/api-docs/engine. */
@Configuration
public class OpenApiConfig {
    @Bean
    public OpenAPI wisenOpenApi() {
        return new OpenAPI().info(new Info().title("WiseN AICC 상담 어시스턴트 API").version("0.2.0")
                .description("응용 API(화면 ↔ 백엔드)와 AI 엔진 계약. 시연 계정은 X-User-Id 헤더로 고른다 (운영: SSO 토큰)."));
    }
}
