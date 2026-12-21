package com.gsn.wisen.knowledge;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "kms_doc")
public class KmsEntity {
    @Id public Integer n;
    @Column(length = 1000) public String title;
    @Column(length = 1_000_000) public String answer;
    @Column(length = 500) public String path;
    @Column(length = 20) public String code;
    @Column(length = 50) public String channel;
    @Column(length = 1000) public String conflict;
    /** 원본 · 수정 · 신규 */
    @Column(length = 10) public String source;
    @Column(length = 1_000_000) public String original;
    /** faq: 질문·답변 쌍 · doc: 문서형 업무지식 (같은 색인, 대상만 구분) */
    @Column(length = 10) public String kind = "doc";
    public Instant updatedAt;
}
