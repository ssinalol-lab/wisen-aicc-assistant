package com.gsn.wisen.qa;

import jakarta.persistence.*;
import java.time.Instant;

/** 루브릭 버전 이력. 루브릭(setId)마다 저장할 때 한 판씩 쌓인다. */
@Entity
@Table(name = "rubric_version", indexes = @Index(columnList = "setId,version"))
public class RubricVersionEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    @Column(length = 30) public String setId;
    public int version;
    @Column(length = 50_000) public String json;
    @Column(length = 20) public String updatedBy;
    @Column(length = 300) public String memo;
    public Instant at;
}
