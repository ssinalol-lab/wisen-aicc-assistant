package com.gsn.wisen.coach;

import jakarta.persistence.*;
import java.time.Instant;

/** 오늘의 코칭 확인 기록. id = 상담사ID_일자. */
@Entity
@Table(name = "coach_ack")
public class CoachAckEntity {
    @Id @Column(length = 40) public String id;
    @Column(length = 20) public String agentId;
    @Column(name = "ack_day", length = 10) public String day;
    @Column(name = "ack_at", length = 16) public String at;
    public Instant createdAt;
}
