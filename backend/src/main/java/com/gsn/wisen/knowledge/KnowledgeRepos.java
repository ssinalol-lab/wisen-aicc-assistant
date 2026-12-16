package com.gsn.wisen.knowledge;

import org.springframework.data.jpa.repository.JpaRepository;

public interface KnowledgeRepos {
    interface KmsRepo extends JpaRepository<KmsEntity, Integer> {}
    interface TypeRepo extends JpaRepository<TypeEntity, String> {}
    interface SettingRepo extends JpaRepository<SettingEntity, Integer> {}
    interface FeedbackRepo extends JpaRepository<FeedbackEntity, Integer> {}
}
