package com.gsn.wisen.integration;

import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.time.Duration;

/** 엔진 호출용 RestClient: 연결 2초, 읽기 timeoutMs, 인증 헤더. */
public final class Http {
    private Http() {}
    public static RestClient client(String baseUrl, String bearer, int timeoutMs) { return client(baseUrl, "Authorization", bearer == null || bearer.isBlank() ? null : "Bearer " + bearer, timeoutMs); }
    public static RestClient client(String baseUrl, String header, String value, int timeoutMs) {
        var f = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build());
        f.setReadTimeout(Duration.ofMillis(Math.max(500, timeoutMs)));
        RestClient.Builder b = RestClient.builder().requestFactory(f).baseUrl(baseUrl == null || baseUrl.isBlank() ? "http://localhost" : baseUrl);
        if (value != null) b.defaultHeader(header, value);
        return b.build();
    }
}
