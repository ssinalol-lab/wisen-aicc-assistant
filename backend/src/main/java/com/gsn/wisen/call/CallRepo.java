package com.gsn.wisen.call;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface CallRepo extends JpaRepository<CallEntity, String> {
    List<CallEntity> findByAgentIdOrderByCallDateDescCallTimeDesc(String agentId);
    List<CallEntity> findAllByOrderByCallDateDescCallTimeDesc();
    long countBySeedTrue();
}
