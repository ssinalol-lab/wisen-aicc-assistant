package com.gsn.wisen.coach;

import jakarta.persistence.*;
import java.time.Instant;

/** 코칭 1건: 팀장·QA 담당자가 상담사에게 남기는 개선 과제. open → ack(상담사 확인) → done(완료). */
@Entity
@Table(name = "coaching", indexes = {@Index(columnList = "agentId"), @Index(columnList = "status")})
public class CoachingEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    @Column(length = 20) public String agentId;
    @Column(length = 20) public String coachId;
    /** 근거 통화(선택) */
    @Column(length = 40) public String callId;
    /** 평가 항목 id(선택) */
    @Column(length = 20) public String itemId;
    @Column(length = 100) public String title;
    @Column(length = 2000) public String note;
    @Column(length = 10) public String due;
    @Column(length = 10) public String status;
    @Column(length = 1000) public String agentComment;
    @Column(length = 1000) public String result;
    public Instant createdAt;
    public Instant ackAt;
    public Instant doneAt;
}
