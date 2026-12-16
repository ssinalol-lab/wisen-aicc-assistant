package com.gsn.wisen.call;

import jakarta.persistence.*;

/** BMT 시연 시나리오 (S01~S12). 대본 줄은 scenario_line 에 있다. */
@Entity
@Table(name = "scenario")
public class ScenarioEntity {
    @Id @Column(length = 10) public String id;
    @Column(length = 200) public String title;
    public int sortNo;
}
