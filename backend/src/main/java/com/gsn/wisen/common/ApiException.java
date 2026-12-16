package com.gsn.wisen.common;

import org.springframework.http.HttpStatus;

public class ApiException extends RuntimeException {
    public final HttpStatus status; public final String code;
    public ApiException(HttpStatus status, String code, String message) { super(message); this.status = status; this.code = code; }
    public static ApiException notFound(String what) { return new ApiException(HttpStatus.NOT_FOUND, "not_found", what + "을(를) 찾을 수 없습니다"); }
    public static ApiException bad(String msg) { return new ApiException(HttpStatus.BAD_REQUEST, "bad_request", msg); }
    public static ApiException forbidden() { return new ApiException(HttpStatus.FORBIDDEN, "forbidden", "권한이 없습니다"); }
}
