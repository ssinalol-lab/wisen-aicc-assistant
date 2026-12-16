package com.gsn.wisen.config;

import com.gsn.wisen.knowledge.KnowledgeService;
import com.gsn.wisen.qa.QaService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** 기동 시: 데모 데이터 적재 → 색인 → 시드 통화 채점. */
@Component
public class Bootstrap implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(Bootstrap.class);
    private final KnowledgeService ks; private final QaService qa; private final com.gsn.wisen.account.Accounts accounts;
    public Bootstrap(KnowledgeService ks, QaService qa, com.gsn.wisen.account.Accounts accounts) { this.ks = ks; this.qa = qa; this.accounts = accounts; }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        accounts.seedIfEmpty();
        qa.loadRubric();
        ks.seedIfEmpty();
        var st = ks.reindex();
        log.info("색인 완료: 지식 {}건, 조각 {}개, {}ms", st.docs(), st.chunks(), st.buildMs());
        qa.seedIfEmpty();
    }
}
