package com.gsn.wisen.dict;

import jakarta.persistence.*;
import java.time.Instant;

/** 개인정보 마스킹 규칙. sort_no 순서로 적용한다. */
@Entity
@Table(name = "mask_rule")
public class MaskRuleEntity {
    @Id public Integer id;
    @Column(length = 40) public String name;
    /** 정규식 (Java·JavaScript 공통 문법) */
    @Column(length = 500) public String pattern;
    /** $1~$9 그룹 참조와 일반 글자 */
    @Column(length = 100) public String replacement;
    @Column(length = 200) public String sample;
    public int sortNo;
    /** AI QA '개인정보 노출' 판정에 씀 */
    public boolean qaPii = true;
    public boolean active = true;
    @Column(length = 300) public String memo;
    public Instant updatedAt;
    @Column(length = 20) public String updatedBy;
}
