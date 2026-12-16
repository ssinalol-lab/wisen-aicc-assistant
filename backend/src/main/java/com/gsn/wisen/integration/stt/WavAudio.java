package com.gsn.wisen.integration.stt;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * 녹취 WAV 를 읽어 채널별 16-bit PCM 으로 바꾼다. PCM 16-bit, μ-law(7), A-law(6) 를 읽고, 목표 샘플레이트로 선형 보간 리샘플링한다.
 * 콜센터 녹취는 보통 8kHz 스테레오(고객·상담사 채널 분리)이고 STT 는 16kHz 모노를 받는다.
 */
public record WavAudio(int sampleRate, int channels, int format, short[][] pcm) {
    public double seconds() { return pcm.length == 0 ? 0 : (double) pcm[0].length / sampleRate; }

    public static WavAudio parse(byte[] b) {
        ByteBuffer x = ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
        if (b.length < 44 || x.getInt(0) != 0x46464952 || x.getInt(8) != 0x45564157) throw new IllegalArgumentException("WAV(RIFF) 파일이 아닙니다");
        int pos = 12, fmt = -1, ch = 0, rate = 0, bits = 0, dataOff = -1, dataLen = 0;
        while (pos + 8 <= b.length) {
            int id = x.getInt(pos), len = x.getInt(pos + 4);
            if (id == 0x20746d66) { fmt = x.getShort(pos + 8) & 0xffff; ch = x.getShort(pos + 10); rate = x.getInt(pos + 12); bits = x.getShort(pos + 22); if (fmt == 0xFFFE && len >= 26) fmt = x.getShort(pos + 32) & 0xffff; }
            else if (id == 0x61746164) { dataOff = pos + 8; dataLen = Math.min(len < 0 ? Integer.MAX_VALUE : len, b.length - dataOff); break; }
            pos += 8 + len + (len & 1);
        }
        if (dataOff < 0 || ch < 1 || rate < 1000) throw new IllegalArgumentException("WAV 형식 정보를 읽지 못했습니다");
        int bps = bits / 8; if (bps < 1) throw new IllegalArgumentException("비트 수가 잘못됐습니다");
        int frames = dataLen / (bps * ch); short[][] out = new short[ch][frames];
        for (int f = 0; f < frames; f++) for (int c = 0; c < ch; c++) {
            int o = dataOff + (f * ch + c) * bps;
            out[c][f] = switch (fmt) {
                case 1 -> bps == 2 ? x.getShort(o) : bps == 1 ? (short) (((b[o] & 0xff) - 128) << 8) : x.getShort(o + bps - 2);
                case 7 -> ulaw(b[o]);
                case 6 -> alaw(b[o]);
                default -> throw new IllegalArgumentException("지원하지 않는 WAV 형식 " + fmt + " (PCM·μ-law·A-law 만)");
            };
        }
        return new WavAudio(rate, ch, fmt, out);
    }

    /** 목표 샘플레이트로 선형 보간. */
    public WavAudio resample(int target) {
        if (target == sampleRate) return this;
        short[][] o = new short[channels][];
        for (int c = 0; c < channels; c++) {
            short[] s = pcm[c]; int n = (int) ((long) s.length * target / sampleRate); short[] r = new short[n];
            for (int i = 0; i < n; i++) { double p = (double) i * sampleRate / target; int k = (int) p; double t = p - k; int a = s[Math.min(k, s.length - 1)], bb = s[Math.min(k + 1, s.length - 1)]; r[i] = (short) Math.round(a + (bb - a) * t); }
            o[c] = r;
        }
        return new WavAudio(target, channels, 1, o);
    }

    /** 채널 c 의 [from, to) 샘플을 little-endian 바이트로. */
    public byte[] bytes(int c, int from, int to) {
        to = Math.min(to, pcm[c].length); ByteBuffer o = ByteBuffer.allocate(Math.max(0, to - from) * 2).order(ByteOrder.LITTLE_ENDIAN);
        for (int i = from; i < to; i++) o.putShort(pcm[c][i]);
        return o.array();
    }

    private static short ulaw(byte v) {
        int u = ~v & 0xff, sign = u & 0x80, exp = (u >> 4) & 7, man = u & 0x0f;
        int s = ((man << 3) + 0x84) << exp; s -= 0x84; return (short) (sign != 0 ? -s : s);
    }

    private static short alaw(byte v) {
        int a = (v ^ 0x55) & 0xff, sign = a & 0x80, exp = (a >> 4) & 7, man = a & 0x0f;
        int s = exp == 0 ? (man << 4) + 8 : ((man << 4) + 0x108) << (exp - 1); return (short) (sign != 0 ? s : -s);
    }
}
