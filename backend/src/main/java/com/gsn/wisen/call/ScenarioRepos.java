package com.gsn.wisen.call;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface ScenarioRepos {
    interface ScenarioRepo extends JpaRepository<ScenarioEntity, String> { List<ScenarioEntity> findAllByOrderBySortNo(); }
    interface LineRepo extends JpaRepository<ScenarioLineEntity, Long> {
        List<ScenarioLineEntity> findAllByOrderByScenarioIdAscSeqAsc();
        List<ScenarioLineEntity> findAllByScenarioIdOrderBySeq(String scenarioId);
    }
    interface PhraseRepo extends JpaRepository<ScenarioPhraseEntity, String> {}
}
