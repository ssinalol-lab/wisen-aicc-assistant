package com.gsn.wisen.common;

import org.springframework.stereotype.Service;
import java.time.Instant;
import java.util.List;

/** 변경 이력(감사 로그). 데모의 addLog / qLog 를 서버에 남긴다. */
@Service
public class Audit {
    private final Repos.AuditRepo repo;
    public Audit(Repos.AuditRepo repo) { this.repo = repo; }

    public void log(String actor, String target, String message) {
        AuditEntity e = new AuditEntity();
        e.at = Instant.now(); e.actor = actor; e.target = target; e.message = message.length() > 2000 ? message.substring(0, 2000) : message;
        repo.save(e);
    }

    public List<AuditEntity> recent(String target) {
        return target == null || target.isBlank() ? repo.findTop200ByOrderByIdDesc() : repo.findTop200ByTargetOrderByIdDesc(target);
    }
}
