package com.gsn.wisen.coach;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface CoachingRepo extends JpaRepository<CoachingEntity, Long> {
    List<CoachingEntity> findAllByOrderByIdDesc();
}

interface CoachAckRepo extends JpaRepository<CoachAckEntity, String> {}
