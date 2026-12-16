package com.gsn.wisen.knowledge;

import jakarta.persistence.*;

@Entity
@Table(name = "search_setting")
public class SettingEntity {
    @Id public Integer id = 1;
    public double alpha = .5;
    public int topk = 3;
    public double minScore = .12;
    @Column(length = 100_000) public String synonyms = "";
    @Column(length = 100_000) public String terms = "";
}
