package com.gsn.wisen.common;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface Repos {
    interface AuditRepo extends JpaRepository<AuditEntity, Long> {
        List<AuditEntity> findTop200ByOrderByIdDesc();
        List<AuditEntity> findTop200ByTargetOrderByIdDesc(String target);
    }
}
