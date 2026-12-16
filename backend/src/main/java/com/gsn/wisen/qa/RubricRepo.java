package com.gsn.wisen.qa;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface RubricRepo extends JpaRepository<RubricVersionEntity, Long> {
    List<RubricVersionEntity> findAllBySetIdOrderByVersionDesc(String setId);
    List<RubricVersionEntity> findAllBySetIdIsNull();
    void deleteAllBySetId(String setId);
}
