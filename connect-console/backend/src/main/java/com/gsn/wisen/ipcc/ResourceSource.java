package com.gsn.wisen.ipcc;

import java.time.LocalDateTime;
import java.util.List;

/** 서버 자원(CPU·메모리·GPU·디스크). 값은 CloudWatch 지표 모양(사용률 %)으로 맞춘다. 비어 있는 값은 null */
public interface ResourceSource {
    record Server(String id, String name, String role, Double cpu, Double mem, Double gpu, Double gpuMem, Double disk, String status, LocalDateTime at) {}
    List<Server> servers(LocalDateTime at, int concurrent);
    String mode();

    /** 경보 단계: 80% 이상 주의, 90% 이상 경고. GPU 메모리는 모델을 올려 두면 늘 높아서 판단에서 뺀다 */
    static String status(Double... v) { double m = 0; for (Double x : v) if (x != null) m = Math.max(m, x); return m >= 90 ? "CRIT" : m >= 80 ? "WARN" : "OK"; }
}
