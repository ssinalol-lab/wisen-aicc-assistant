package com.gsn.wisen.call;

import jakarta.persistence.*;
import java.time.Instant;

/** 통화 1건과 그 요약·AI QA 결과 (설계서 call_session + call_summary + qa_result 를 시연용으로 한 테이블에). */
@Entity
@Table(name = "call_record", indexes = {@Index(columnList = "agentId"), @Index(columnList = "callDate")})
public class CallEntity {
    @Id @Column(length = 40) public String id;
    @Column(length = 20) public String agentId;
    @Column(length = 10) public String callDate;
    @Column(length = 5) public String callTime;
    @Column(length = 10) public String scenarioId;
    @Column(length = 200) public String title;
    @Column(length = 500) public String ops;
    public boolean seed;
    @Column(length = 200_000) public String linesJson;
    @Column(length = 100_000) public String summaryJson;
    @Column(length = 200_000) public String qaJson;
    @Column(length = 50_000) public String reviewJson;
    public double total;
    @Column(length = 2) public String grade;
    /** auto · review · confirmed · appeal */
    @Column(length = 10) public String status;
    public Instant createdAt;
    /** AI 채점 원본(검수 조정 전). qaJson 은 검수 조정까지 반영한 결과. */
    @Column(length = 200_000) public String aiQaJson;
    @Column(length = 30) public String rubricId;
    public Integer rubricVersion;
}
