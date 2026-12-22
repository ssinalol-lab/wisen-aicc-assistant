package com.gsn.wisen.integration.ai;

import com.gsn.wisen.knowledge.KnowledgeService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.concurrent.*;

/**
 * KMS 등록·수정·삭제·되돌리기·파일 반영·BMT 원본 복구와 상담유형 변경을 AI 엔진 서버 색인에 바로 반영한다 (remote 모드에서만).
 * 파일 반영처럼 여러 건이 한꺼번에 바뀌면 1.5초 동안 모아 한 번에 보낸다. 실패하면 30초 뒤 한 번 더 보내고,
 * 그래도 실패하면 로그만 남긴다 (관리자 사전 처리 /api/v1/admin/kms-index 로 다시 맞출 수 있음).
 */
@Component
public class KmsEngineSync {
    private static final Logger log = LoggerFactory.getLogger(KmsEngineSync.class);
    private final AiEngines ai;
    private final ScheduledExecutorService ex = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "kms-engine-sync"); t.setDaemon(true); return t; });
    private boolean types;
    private final Set<Integer> changed = new LinkedHashSet<>(), deleted = new LinkedHashSet<>();
    private ScheduledFuture<?> pending;
    private volatile Map<String, Object> last = Map.of();

    public KmsEngineSync(AiEngines ai) { this.ai = ai; }

    @EventListener
    public synchronized void on(KnowledgeService.KmsChanged e) {
        if (!ai.remote()) return;
        if (e.deleted()) { deleted.add(e.n()); changed.remove(e.n()); } else { changed.add(e.n()); deleted.remove(e.n()); }
        if (pending != null) pending.cancel(false);
        pending = ex.schedule(() -> flush(1), 1500, TimeUnit.MILLISECONDS);
    }

    @EventListener
    public synchronized void on(KnowledgeService.TypesChanged e) {
        if (!ai.remote()) return;
        types = true;
        if (pending != null) pending.cancel(false);
        pending = ex.schedule(() -> flush(1), 1500, TimeUnit.MILLISECONDS);
    }

    private void flush(int attempt) {
        List<Integer> c, d; boolean t;
        synchronized (this) { c = new ArrayList<>(changed); d = new ArrayList<>(deleted); t = types; changed.clear(); deleted.clear(); types = false; }
        if (c.isEmpty() && d.isEmpty() && !t) return;
        try {
            if (t) ai.syncAll(); // 상담유형 사전부터 (지운 KMS 도 이때 함께 정리됨)
            var r = ai.kmsChanged(c, d);
            last = Map.of("at", System.currentTimeMillis(), "changed", c, "deleted", d, "types", t, "jobId", r == null ? "" : r.job_id(), "ok", true);
            log.info("AI 엔진 KMS 반영: 변경 {} 삭제 {} 작업 {}", c, d, r == null ? "-" : r.job_id());
        } catch (RuntimeException err) {
            last = Map.of("at", System.currentTimeMillis(), "changed", c, "deleted", d, "ok", false, "error", String.valueOf(err.getMessage()));
            log.warn("AI 엔진 KMS 반영 실패 ({}회): {}", attempt, err.getMessage());
            if (attempt < 2) {
                synchronized (this) { types |= t; for (int n : c) if (!deleted.contains(n)) changed.add(n); for (int n : d) if (!changed.contains(n)) deleted.add(n); }
                ex.schedule(() -> flush(attempt + 1), 30, TimeUnit.SECONDS);
            }
        }
    }

    /** 마지막 반영 결과 (GET /api/v1/system/engines 의 ai.kmsSync). */
    public Map<String, Object> last() { return last; }
}
