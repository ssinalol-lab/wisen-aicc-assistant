package com.gsn.wisen.knowledge;

import jakarta.persistence.*;

@Entity
@Table(name = "consult_type")
public class TypeEntity {
    @Id @Column(length = 20) public String code;
    @Column(length = 100) public String large;
    @Column(length = 100) public String middle;
    @Column(length = 100) public String small;
    @Column(length = 10) public String source;
}
