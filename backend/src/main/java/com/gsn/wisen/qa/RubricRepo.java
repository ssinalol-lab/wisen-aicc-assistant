package com.gsn.wisen.qa;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface RubricRepo extends JpaRepository<RubricVersionEntity, Long> {
    Optional<RubricVersionEntity> findTopByOrderByVersionDesc();
    List<RubricVersionEntity> findAllByOrderByVersionDesc();
}
