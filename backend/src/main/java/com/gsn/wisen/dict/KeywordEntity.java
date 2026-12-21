package com.gsn.wisen.dict;

import jakarta.persistence.*;
import java.time.Instant;

/** 키워드 사전: term 업무용어(대화록 밑줄·TA 키워드·STT 사전) · stop 제외어(자동 추출에서 뺌). */
@Entity
@Table(name = "keyword")
public class KeywordEntity {
    @Id public Integer id;
    @Column(length = 60) public String word;
    /** term · stop */
    @Column(length = 10) public String kind;
    @Column(length = 20) public String category;
    /** STT 사전 표기 (DisplayAs). 비우면 word */
    @Column(length = 60) public String display;
    public boolean stt = true;
    public boolean active = true;
    @Column(length = 200) public String memo;
    public Instant updatedAt;
    @Column(length = 20) public String updatedBy;
}
