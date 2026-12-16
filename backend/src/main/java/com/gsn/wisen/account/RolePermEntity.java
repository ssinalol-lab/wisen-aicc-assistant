package com.gsn.wisen.account;

import jakarta.persistence.*;

/** 역할별 기능 권한. features 는 쉼표로 구분한 기능 코드. */
@Entity
@Table(name = "role_perm")
public class RolePermEntity {
    @Id @Column(length = 10) public String role;
    @Column(length = 300) public String features;
}
