package com.gsn.wisen.knowledge;

import jakarta.persistence.*;

@Entity
@Table(name = "recommend_feedback")
public class FeedbackEntity {
    @Id public Integer kmsNo;
    public int score;
}
