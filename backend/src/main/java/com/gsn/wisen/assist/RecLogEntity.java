package com.gsn.wisen.assist;

import jakarta.persistence.*;
import java.time.Instant;

/** 추천 결과 이력: 통화별로 무엇을 추천했고(근거 문서·단락) 상담사가 열어 봤는지·활용했는지. */
@Entity
@Table(name = "recommend_log")
public class RecLogEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    @Column(length = 40) public String callId;
    @Column(length = 20) public String agentId;
    public Instant shownAt;
    @Column(length = 10) public String callDate;
    /** doc · faq · script · nba */
    @Column(length = 10) public String kind;
    @Column(length = 20) public String ref;
    @Column(length = 300) public String title;
    public Integer docNo;
    @Column(length = 300) public String docTitle;
    @Column(length = 1000) public String evidence;
    @Column(length = 20) public String typeCode;
    public Integer rnk;
    public Integer score;
    public boolean clicked;
    public boolean adopted;
    public int vote;
    public Instant clickedAt;
    public Instant adoptedAt;
    public boolean seed;
}
