package com.gsn.wisen.assist;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

public interface AssistRepos {
    interface ScriptRepo extends JpaRepository<ScriptEntity, Integer> {}
    interface NbaRepo extends JpaRepository<NbaRuleEntity, Integer> {}
    interface RecLogRepo extends JpaRepository<RecLogEntity, Long> {
        Optional<RecLogEntity> findByCallIdAndKindAndRef(String callId, String kind, String ref);
        List<RecLogEntity> findByCallIdOrderByIdAsc(String callId);
        List<RecLogEntity> findByCallDateGreaterThanEqual(String from);
        List<RecLogEntity> findTop300ByOrderByIdDesc();
        @Transactional @Modifying @Query("delete from RecLogEntity r where r.seed = true") int deleteSeed();
    }
}
