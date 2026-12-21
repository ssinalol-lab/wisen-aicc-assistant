package com.gsn.wisen.dict;

import org.springframework.data.jpa.repository.JpaRepository;

public interface DictRepos {
    interface KeywordRepo extends JpaRepository<KeywordEntity, Integer> {}
    interface MaskRuleRepo extends JpaRepository<MaskRuleEntity, Integer> {}
}
