package com.gsn.wisen.config;

import com.gsn.wisen.knowledge.KnowledgeService;
import com.gsn.wisen.qa.QaService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** 기동 시: DB(Flyway 시드 SQL로 적재됨)에서 계정·시나리오·평가기준을 읽고 지식 색인을 만든다. */
@Component
public class Bootstrap implements ApplicationRunner {
    private static final Logger log = LoggerFactory.getLogger(Bootstrap.class);
    private final com.gsn.wisen.assist.AssistService assist; private final com.gsn.wisen.call.CallRepo calls;
    private final KnowledgeService ks; private final QaService qa; private final com.gsn.wisen.account.Accounts accounts; private final com.gsn.wisen.call.Scenarios scenarios;
    /** true 면 시드 통화가 없을 때 시나리오·상담사 습관으로 평가 통화를 새로 만든다 (시드 SQL 을 다시 뽑을 때만 쓴다). */
    @org.springframework.beans.factory.annotation.Value("${wisen.seed.generate:false}") boolean generate;
    /** true(기본)면 시드 평가 통화의 날짜를 오늘 기준 최근 영업일로 옮긴다. 운영 DB에서는 시드가 없으므로 영향 없음. */
    @org.springframework.beans.factory.annotation.Value("${wisen.seed.shift-dates:true}") boolean shiftDates;

    @org.springframework.beans.factory.annotation.Autowired com.gsn.wisen.dict.MaskService masks;

    public Bootstrap(KnowledgeService ks, QaService qa, com.gsn.wisen.account.Accounts accounts, com.gsn.wisen.call.Scenarios scenarios, com.gsn.wisen.assist.AssistService assist, com.gsn.wisen.call.CallRepo calls) {
        this.assist = assist; this.calls = calls; this.ks = ks; this.qa = qa; this.accounts = accounts; this.scenarios = scenarios;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        log.info("마스킹 규칙 {}개 적용", masks.reload());
        accounts.ensureRoles();
        scenarios.reload();
        qa.loadRubric();
        ks.ensureSetting();
        var st = ks.reindex();
        log.info("색인 완료: 지식 {}건, 조각 {}개, {}ms · 시나리오 {}개 · 계정 {}명", st.docs(), st.chunks(), st.buildMs(), scenarios.all().size(), accounts.all().size());
        if (generate) log.info("시드 통화 생성: {}건", qa.seedIfEmpty());
        if (shiftDates) { int n = qa.shiftSeedDates(); if (n > 0) log.info("시드 통화 {}건의 날짜를 최근 영업일로 옮김", n); }
        assist.reload();
        log.info("추천 이력(시연용 시드 통화) {}건 생성 · 스크립트 {}개 · NBA 룰 {}개", assist.reseed(calls.findAll()), assist.scriptList().size(), assist.ruleList().size());
    }
}
