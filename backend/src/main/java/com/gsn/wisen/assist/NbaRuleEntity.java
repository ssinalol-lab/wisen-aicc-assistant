package com.gsn.wisen.assist;

import jakarta.persistence.*;
import java.time.Instant;

/** Next Best Action 룰: 상담유형·상황별로 상담사가 다음에 처리할 일 (관리자 등록·수정). */
@Entity
@Table(name = "nba_rule")
public class NbaRuleEntity {
    @Id public Integer id;
    @Column(length = 200) public String codes;
    /** always · keyword · neg */
    @Column(length = 10) public String cond;
    @Column(length = 300) public String keywords;
    @Column(length = 300) public String action;
    /** 확인 · 처리 · 안내 · 이관 · 후속 */
    @Column(length = 10) public String category;
    public Integer kmsNo;
    public int priority = 50;
    public boolean active = true;
    public Instant updatedAt;
    @Column(length = 20) public String updatedBy;
}
