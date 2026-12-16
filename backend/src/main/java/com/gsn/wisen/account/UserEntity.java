package com.gsn.wisen.account;

import jakarta.persistence.*;
import java.time.Instant;

/** 어드민에서 관리하는 사용자. 운영에서는 SSO(IF-21) 사용자와 사번으로 맞춘다. */
@Entity
@Table(name = "app_user")
public class UserEntity {
    @Id @Column(length = 20) public String id;
    @Column(length = 40) public String name;
    @Column(length = 40) public String team;
    /** agent · lead · qa · admin */
    @Column(length = 10) public String role;
    public boolean active = true;
    /** 시드 통화 생성용: 상담사의 취약 습관 코드(쉼표 구분)와 그 습관이 나올 확률. 운영 계정은 비워 둔다. */
    @Column(length = 100) public String seedHabits;
    public Double seedRate;
    /** 목록 정렬 순번. */
    public Integer sortNo;
    public Instant createdAt;
    public Instant updatedAt;
}
