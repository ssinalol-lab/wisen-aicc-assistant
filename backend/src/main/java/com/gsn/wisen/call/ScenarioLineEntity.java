package com.gsn.wisen.call;

import jakarta.persistence.*;

/** 시나리오 대본 한 줄. role a=상담사, c=고객. */
@Entity
@Table(name = "scenario_line", indexes = @Index(columnList = "scenarioId,seq"))
public class ScenarioLineEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    @Column(length = 10) public String scenarioId;
    public int seq;
    @Column(length = 1) public String role;
    @Column(length = 2000) public String text;
}
