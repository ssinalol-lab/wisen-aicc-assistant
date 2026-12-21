package com.gsn.wisen.assist;

import jakarta.persistence.*;
import java.time.Instant;

/** 상담 스크립트 (등록된 문구를 상담유형·대화 단계로 추천, AI 생성 없음). */
@Entity
@Table(name = "assist_script")
public class ScriptEntity {
    @Id public Integer id;
    /** 적용 상담유형 코드 접두어, 쉼표 구분. 비우면 모든 유형 */
    @Column(length = 200) public String codes;
    /** open · verify · empathy · guide · hold · close */
    @Column(length = 10) public String stage;
    @Column(length = 100) public String title;
    @Column(length = 1000) public String body;
    /** 고객 발화 키워드 (| 구분) */
    @Column(length = 300) public String keywords;
    public Integer kmsNo;
    public int sortNo;
    public boolean active = true;
    public Instant updatedAt;
    @Column(length = 20) public String updatedBy;
}
