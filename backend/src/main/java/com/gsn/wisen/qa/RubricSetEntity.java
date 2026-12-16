package com.gsn.wisen.qa;

import jakarta.persistence.*;
import java.time.Instant;

/** 루브릭(평가기준) 하나. 팀마다 루브릭 하나가 적용되고, 지정되지 않은 팀은 기본 루브릭으로 평가한다. */
@Entity
@Table(name = "rubric_set")
public class RubricSetEntity {
    @Id @Column(length = 30) public String id;
    @Column(length = 60) public String name;
    @Column(length = 300) public String descr;
    /** 쉼표로 구분한 팀 이름 */
    @Column(length = 1000) public String teams;
    public boolean isDefault;
    public int version;
    /** 현재 판의 Rubric JSON */
    @Column(length = 50_000) public String json;
    public Instant updatedAt;
}
