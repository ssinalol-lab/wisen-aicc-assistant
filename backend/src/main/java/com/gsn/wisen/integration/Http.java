package com.gsn.wisen.integration;

import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;

/** 엔진 호출용 RestClient: 연결 2초, 읽기 timeoutMs, 인증 헤더. JVM 프록시 설정(-Dhttps.proxyHost 등)이 있으면 따른다. */
public final class Http {
    private Http() {}
    public static RestClient client(String baseUrl, String bearer, int timeoutMs) { return client(baseUrl, "Authorization", bearer == null || bearer.isBlank() ? null : "Bearer " + bearer, timeoutMs); }
    // HTTP/1.1 고정: JDK 기본(HTTP/2)은 평문 http 에서 h2c 업그레이드를 시도하고, uvicorn(AI 엔진)은 이를 지원하지 않아 POST 본문이 유실돼 422 가 난다
    public static RestClient client(String baseUrl, String header, String value, int timeoutMs) {
        var f = new JdkClientHttpRequestFactory(HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).proxy(java.net.ProxySelector.getDefault()).connectTimeout(Duration.ofSeconds(2)).build());
        f.setReadTimeout(Duration.ofMillis(Math.max(500, timeoutMs)));
        RestClient.Builder b = RestClient.builder().requestFactory(f).baseUrl(baseUrl == null || baseUrl.isBlank() ? "http://localhost" : baseUrl);
        if (value != null) b.defaultHeader(header, value);
        return b.build();
    }
}
