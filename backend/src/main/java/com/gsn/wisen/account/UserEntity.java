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
    public Instant createdAt;
    public Instant updatedAt;
}
