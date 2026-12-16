package com.gsn.wisen.call;

import jakarta.persistence.*;

/** 대본 변형(variant)에 쓰는 표준 문구: greeting · verify · closing. */
@Entity
@Table(name = "scenario_phrase")
public class ScenarioPhraseEntity {
    @Id @Column(length = 20) public String phraseKey;
    @Column(length = 500) public String phrase;
}
