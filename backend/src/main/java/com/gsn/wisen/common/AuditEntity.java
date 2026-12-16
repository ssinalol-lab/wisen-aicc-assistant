package com.gsn.wisen.common;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "audit_log", indexes = @Index(columnList = "at"))
public class AuditEntity {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) public Long id;
    public Instant at;
    @Column(length = 20) public String actor;
    @Column(length = 30) public String target;
    @Column(length = 2000) public String message;
}
