package com.gsn.wisen.qa;

import jakarta.persistence.*;
import java.time.Instant;

/** 평가기준(루브릭) 버전 이력. 가장 큰 version 이 현재 적용 기준이다. */
@Entity
@Table(name = "rubric_version", indexes = @Index(columnList = "version"))
public class RubricVersionEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    public int version;
    @Column(length = 50_000) public String json;
    @Column(length = 20) public String updatedBy;
    @Column(length = 300) public String memo;
    public Instant at;
}
