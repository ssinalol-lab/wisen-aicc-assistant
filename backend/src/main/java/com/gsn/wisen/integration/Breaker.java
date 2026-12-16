package com.gsn.wisen.integration;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 간단한 차단기: 연속 N번 실패하면 cooldown 동안 호출하지 않고 곧바로 대체 경로로 간다.
 * 상태와 최근 지연·오류는 /api/v1/system/engines 에 보인다.
 */
public final class Breaker {
    private final String name; private final int threshold; private final long cooldownMs;
    private final AtomicInteger fails = new AtomicInteger(); private final AtomicLong openUntil = new AtomicLong();
    private final AtomicLong calls = new AtomicLong(), errors = new AtomicLong(), lastMs = new AtomicLong(-1);
    private volatile String lastError = ""; private volatile long lastAt;

    public Breaker(String name) { this(name, 3, 30_000); }
    public Breaker(String name, int threshold, long cooldownMs) { this.name = name; this.threshold = threshold; this.cooldownMs = cooldownMs; }

    public boolean allow() { return System.currentTimeMillis() >= openUntil.get(); }
    public void ok(long ms) { calls.incrementAndGet(); fails.set(0); lastMs.set(ms); lastAt = System.currentTimeMillis(); }
    public void fail(long ms, Throwable e) {
        calls.incrementAndGet(); errors.incrementAndGet(); lastMs.set(ms); lastAt = System.currentTimeMillis();
        lastError = e == null ? "" : (e.getClass().getSimpleName() + ": " + String.valueOf(e.getMessage()));
        if (fails.incrementAndGet() >= threshold) { openUntil.set(System.currentTimeMillis() + cooldownMs); fails.set(0); }
    }

    public java.util.Map<String, Object> view() {
        return java.util.Map.of("name", name, "open", !allow(), "calls", calls.get(), "errors", errors.get(), "lastMs", lastMs.get(),
                "lastError", lastError, "lastAt", lastAt);
    }
}
