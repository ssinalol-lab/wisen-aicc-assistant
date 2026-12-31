package com.gsn.wisen.ipcc;

/**
 * Erlang C. 포기를 세지 않는 보수적인 계산이라 실제보다 인원이 조금 많게 나온다.
 * 화면(frontend/src/wfm/engine.ts)과 같은 식이며 WfmTest 와 check-parity 가 두 쪽 값을 비교한다.
 */
final class Erlang {
    private Erlang() {}

    /** 기다릴 확률. a = 시간당 부하(건수 × 처리시간 ÷ 구간 길이) */
    static double wait(double a, int n) {
        if (a <= 0) return 0; if (n <= a) return 1;
        double b = 1; for (int k = 1; k <= n; k++) b = a * b / (k + a * b);
        return n * b / (n - a * (1 - b));
    }
    /** [서비스레벨 %, 평균 대기 초]. 인원이 부하보다 적으면 대기가 계속 늘어 평균 대기를 구할 수 없다(null) */
    private static Double[] at(double calls, double aht, double span, int n, int sec) {
        double a = calls * aht / span; if (calls <= 0) return new Double[]{100.0, 0.0}; if (n <= a) return new Double[]{0.0, null};
        double p = wait(a, n); return new Double[]{100 * (1 - p * Math.exp(-(n - a) * sec / aht)), p * aht / (n - a)};
    }
    /** 여러 그룹을 나눠 맡아 인원이 소수일 때는 앞뒤 정수의 값을 이어 붙인다 */
    static Double[] service(double calls, double aht, double span, double agents, int sec) {
        int n = (int) Math.floor(agents); double f = agents - n; Double[] x = at(calls, aht, span, n, sec); if (f < 1e-9) return x;
        Double[] y = at(calls, aht, span, n + 1, sec); return new Double[]{x[0] + (y[0] - x[0]) * f, x[1] == null || y[1] == null ? y[1] : (Double) (x[1] + (y[1] - x[1]) * f)};
    }
    /** 목표 서비스레벨을 지키는 가장 적은 인원 */
    static int required(double calls, double aht, double span, double goal, int sec) {
        if (calls <= 0 || aht <= 0) return 0; int n = (int) Math.floor(calls * aht / span) + 1; while (n < 2000 && at(calls, aht, span, n, sec)[0] < goal) n++; return n;
    }
}
