package com.gsn.wisen.integration.stt;

import com.gsn.wisen.call.CallService;

/**
 * WiseN STT 는 중간 자막(partial)을 주지 않고 문장이 끝나야 결과가 온다. 그동안 화면이 멈춘 것처럼 보이지 않게,
 * 보내는 음성에 말소리가 있으면 그 화자 쪽에 "인식 중 (…)" 말풍선을 띄운다 (글자는 없음, 분석에도 안 씀).
 * 확정 문장이 오면 화면이 말풍선을 지우고, 말이 이어지면 다시 띄운다. 말이 멈췄는데 결과가 안 오면 잠시 뒤 내린다.
 */
final class VoiceDots {
    /** 말소리 기준 -50 dBFS (16비트 RMS ≈ 104). 고객 BMT 샘플 1건(107초)에서 무음 중앙값 -70~-78, 화자 구간이 깨끗이 나뉨. 29일 샘플로 다시 볼 것 */
    static final double ON_RMS = 32768 * Math.pow(10, -50 / 20.0);
    /** 0.2초(음성 기준) 이어져야 켬. 확정 문장이 안 오면 말이 멈춘 뒤 3초에 내림 (확정은 샘플에서 가장 늦어도 1.9초) */
    static final double ONSET_SEC = 0.2; static final long RESEND_MS = 400, END_MS = 3000;
    private final CallService calls; private final CallService.Session s; private final String role; private final int rate;
    private long lastVoice, lastSent; private int run; private boolean on;

    VoiceDots(CallService calls, CallService.Session s, String role, int rate) { this.calls = calls; this.s = s; this.role = role; this.rate = rate; }

    synchronized void feed(short[] pcm, int from, int to) {
        long now = System.currentTimeMillis(); double sum = 0; int n = 0;
        for (int i = Math.max(0, from), e = Math.min(pcm.length, to); i < e; i++) { sum += (double) pcm[i] * pcm[i]; n++; }
        boolean voice = n > 0 && Math.sqrt(sum / n) > ON_RMS;
        run = voice ? run + n : 0;
        // 0.2초 이어진 소리만 말로 본다 (켤 때도, 켜 둔 동안 시간을 늘릴 때도) — 짧은 잡음으로 뜨거나 오래 남지 않게
        if (voice && run >= rate * ONSET_SEC) {
            lastVoice = now;
            if (!on || now - lastSent > RESEND_MS) { calls.partialHint(s, role); lastSent = now; on = true; }
        } else if (!voice && on && now - lastVoice > END_MS) { on = false; calls.partialEnd(s, role); }
    }

    /** 확정 문장이 왔다: 화면은 말풍선을 지웠으니 처음 상태로 (다시 0.2초 말이 이어지면 띄움) */
    synchronized void reset() { on = false; run = 0; }

    synchronized void end() { if (on) { on = false; calls.partialEnd(s, role); } }
}
