package com.gsn.wisen.ipcc;

import java.time.LocalDateTime;
import java.util.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** 모의 서버 자원. 동시 통화와 시각으로 값을 정해 서버 없는 단독 HTML(offline/server.ts)과 같은 숫자가 나온다 */
@Component
@ConditionalOnProperty(name = "cc.resources", havingValue = "sim", matchIfMissing = true)
class SimResources implements ResourceSource {
    // id, 이름, 역할, CPU 기본·증가, 메모리 기본·증가, GPU 기본·증가(GPU 없으면 -1), 디스크
    static final Object[][] SPEC = {
        {"gw-1", "AI 연동 G/W 1", "통화 음성·이벤트 중계", 18, 45, 34, 14, -1, 0, 41},
        {"gw-2", "AI 연동 G/W 2", "통화 음성·이벤트 중계", 17, 44, 33, 14, -1, 0, 40},
        {"was-1", "AICC WAS 1", "Agent Assist·통합 어드민", 21, 38, 47, 18, -1, 0, 46},
        {"was-2", "AICC WAS 2", "Agent Assist·통합 어드민", 20, 37, 46, 18, -1, 0, 45},
        {"gpu-1", "sLLM·요약 GPU 1", "요약·답변 생성·검색", 14, 24, 41, 10, 22, 62, 63},
        {"gpu-2", "sLLM·요약 GPU 2", "요약·답변 생성·검색", 13, 23, 40, 10, 20, 60, 62},
        {"cc-1", "통합관리콘솔", "통계·전광판·모니터링", 11, 12, 38, 6, -1, 0, 31},
        {"db-1", "DB (RDS)", "상담·통계 데이터", 19, 30, 52, 9, -1, 0, 57},
    };
    static double r1(double v) { return Math.round(Math.min(99, Math.max(1, v)) * 10) / 10.0; }

    @Override public List<Server> servers(LocalDateTime at, int concurrent) {
        double load = Math.min(1, concurrent / 100.0), m = at.toLocalTime().toSecondOfDay() / 60.0; List<Server> out = new ArrayList<>();
        for (int k = 0; k < SPEC.length; k++) {
            Object[] s = SPEC[k]; int[] n = new int[7]; for (int i = 0; i < 7; i++) n[i] = (Integer) s[i + 3];
            double w = Math.sin(m / 7 + k * 1.7) * 0.5 + Math.sin(m / 2.3 + k * 0.9) * 0.5;
            Double cpu = r1(n[0] + n[1] * load + 4 * w), mem = r1(n[2] + n[3] * load + 1.5 * w), gpu = n[4] < 0 ? null : r1(n[4] + n[5] * load + 5 * w), gm = n[4] < 0 ? null : r1(78 + 6 * load), disk = r1(n[6] + 0.3 * w);
            out.add(new Server((String) s[0], (String) s[1], (String) s[2], cpu, mem, gpu, gm, disk, ResourceSource.status(cpu, mem, gpu, disk), at));
        }
        return out;
    }
    @Override public String mode() { return "모의 데이터"; }
}
