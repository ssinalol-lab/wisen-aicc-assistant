#!/usr/bin/env python3
"""STT 문자 오류율(CER) 비교.

정답 전사(ref)와 STT 결과(hyp 여러 개)를 화자별로 이어 붙여 글자 단위 편집 거리로 CER 을 낸다.
같은 정답으로 여러 STT 를 한 번에 비교한다 (예: WiseN STT vs Amazon Transcribe).

  python3 cer.py --ref ref.txt --hyp WiseN=wisen.json --hyp Transcribe=aws.json [--md out.md]

입력 형식 (ref · hyp 공통, 확장자로 구분)
  .txt  : 한 줄에 발화 하나. 앞에 "고객:" "상담사:" (또는 c: a:) 를 붙이면 화자별 CER 도 낸다.
          '#' 로 시작하는 줄은 무시.
  .json : WiseN 통화 snapshot (GET /api/v1/calls/{id}/snapshot) 의 segments,
          또는 시연 대본처럼 [{"r":"c|a","t":"..."}] 목록.
          snapshot 의 '인식 의심'(suspect) 말풍선은 기본으로 포함한다 (--drop-suspect 로 뺌).

정규화 (양쪽 같게)
  - 유니코드 NFC, 공백·문장부호 제거, 영문 소문자.
  - STT 결과는 WiseN 마스킹이 된 상태라 '*' 가 들어 있다. --mask-rules 로 같은 마스킹 규칙
    (GET /api/v1/admin/mask-rules 결과 JSON)을 정답에도 적용한 뒤 양쪽 '*' 를 지운다.
    그래서 마스킹된 숫자(생년월일·전화번호 등)는 CER 에서 빠진다. CER(숫자 제외)도 함께 낸다.
  - 숫자 표기 차이(이십 vs 20)는 오류로 센다. 공정하게 보려면 정답을 화면 표기 기준으로 적는다.
"""
import argparse, json, re, sys, unicodedata
from collections import Counter
from difflib import SequenceMatcher

SPK = {'고객': 'c', 'c': 'c', 'customer': 'c', 'rx': 'c', '상담사': 'a', 'a': 'a', 'agent': 'a', 'tx': 'a'}
NAME = {'c': '고객', 'a': '상담사', '?': '화자 미표기'}


def load(path, drop_suspect=False):
    """[(speaker, text)]"""
    if path.lower().endswith('.json'):
        with open(path, encoding='utf-8') as f:
            d = json.load(f)
        segs = d.get('segments', d.get('lines', d)) if isinstance(d, dict) else d
        out = []
        for s in segs:
            if drop_suspect and s.get('suspect'):
                continue
            out.append((SPK.get(str(s.get('r', '?')).lower(), '?'), str(s.get('t', ''))))
        return out
    out = []
    with open(path, encoding='utf-8-sig') as f:
        for ln in f:
            ln = ln.strip()
            if not ln or ln.startswith('#'):
                continue
            m = re.match(r'^\s*([^:：\s]{1,10})\s*[:：]\s*(.*)$', ln)
            if m and m.group(1).lower() in SPK:
                out.append((SPK[m.group(1).lower()], m.group(2)))
            else:
                out.append(('?', ln))
    return out


MASK = []


def load_rules(path):
    with open(path, encoding='utf-8') as f:
        rs = json.load(f)
    for r in sorted((x for x in rs if x.get('active', True)), key=lambda x: x.get('sortNo', 0)):
        pat = r['pattern']
        try:
            MASK.append((re.compile(pat), r['replacement']))
        except re.error as e:
            print(f"마스킹 규칙 {r.get('id')} 은 파이썬 정규식으로 못 읽어 건너뜀: {e}", file=sys.stderr)


def mask(t):
    for rx, rep in MASK:
        t = rx.sub(lambda m: re.sub(r'\$(\d)', lambda g: (m.group(int(g.group(1))) or '') if int(g.group(1)) <= (rx.groups) else '', rep), t)
    return t


def norm(t, digits=True):
    t = unicodedata.normalize('NFC', t).lower().replace('*', '')
    t = ''.join(ch for ch in t if ch.isalnum())
    if not digits:
        t = re.sub(r'\d', '', t)
    return t


def edits(r, h):
    """(치환, 삭제, 삽입) — 레벤슈타인 정렬."""
    n, m = len(r), len(h)
    prev = [(j, 0, 0, j) for j in range(m + 1)]  # (cost, S, D, I)
    for i in range(1, n + 1):
        cur = [(i, 0, i, 0)] + [None] * m
        for j in range(1, m + 1):
            if r[i - 1] == h[j - 1]:
                cur[j] = prev[j - 1]
                continue
            s, d, ins = prev[j - 1], prev[j], cur[j - 1]
            best = min((s[0], 0), (d[0], 1), (ins[0], 2))
            if best[1] == 0: cur[j] = (s[0] + 1, s[1] + 1, s[2], s[3])
            elif best[1] == 1: cur[j] = (d[0] + 1, d[1], d[2] + 1, d[3])
            else: cur[j] = (ins[0] + 1, ins[1], ins[2], ins[3] + 1)
        prev = cur
    return prev[m][1:]


def by_speaker(lines):
    g = {}
    for sp, t in lines:
        g.setdefault(sp, []).append(t)
    return g


def diffs(r, h, k=12):
    """정답과 다른 곳 (정답 → STT) 예시."""
    out = Counter()
    for op, a, b, c, d in SequenceMatcher(None, r, h, autojunk=False).get_opcodes():
        if op != 'equal':
            out[(r[a:b] or '∅', h[c:d] or '∅')] += 1
    return out.most_common(k)


def main():
    ap = argparse.ArgumentParser(description='STT CER 비교')
    ap.add_argument('--ref', required=True, help='정답 전사 (.txt 또는 .json)')
    ap.add_argument('--hyp', action='append', required=True, help='이름=파일 (여러 번)')
    ap.add_argument('--drop-suspect', action='store_true', help="'인식 의심' 말풍선 빼고 계산")
    ap.add_argument('--mask-rules', help='WiseN 마스킹 규칙 JSON (정답에도 같은 마스킹 적용)')
    ap.add_argument('--md', help='결과를 Markdown 으로도 저장')
    a = ap.parse_args()

    if a.mask_rules:
        load_rules(a.mask_rules)
    ref = [(sp, mask(t)) for sp, t in load(a.ref)]
    rg = by_speaker(ref)
    speakers = [s for s in ('c', 'a', '?') if s in rg]
    split = speakers != ['?']
    rows, notes = [], []
    for spec in a.hyp:
        name, _, path = spec.partition('=')
        if not path:
            name, path = path or spec, spec
        hyp = load(path, a.drop_suspect)
        hg = by_speaker(hyp)
        res = {}
        for digits in (True, False):
            tot = [0, 0, 0, 0]  # N S D I
            per = {}
            keys = speakers if split else ['?']
            for sp in keys:
                r = norm(''.join(rg.get(sp, [])) if split else ''.join(t for _, t in ref), digits)
                h = norm(''.join(hg.get(sp, [])) if split else ''.join(t for _, t in hyp), digits)
                S, D, I = edits(r, h)
                per[sp] = (len(r), S, D, I)
                for i, v in enumerate((len(r), S, D, I)):
                    tot[i] += v
            res[digits] = (tot, per)
        tot, per = res[True]
        cer = lambda t: (t[1] + t[2] + t[3]) / t[0] * 100 if t[0] else float('nan')
        rows.append((name, len(hyp), cer(tot), cer(res[False][0]), tot, {sp: cer(v) for sp, v in per.items()}))
        r_all = norm(''.join(''.join(rg.get(sp, [])) for sp in speakers))
        h_all = norm(''.join(''.join(hg.get(sp, [])) for sp in speakers)) if split else norm(''.join(t for _, t in hyp))
        notes.append((name, diffs(r_all, h_all)))

    L = []
    L.append(f'정답: {a.ref} · 발화 {len(ref)}개 · 글자 {sum(len(norm(t)) for _, t in ref)}자 (공백·문장부호 제외)')
    L.append('')
    hdr = '| STT | 문장 수 | CER 전체 | CER 숫자 제외 | ' + ' | '.join(f'CER {NAME[s]}' for s in speakers if split) + (' | ' if split else '') + '치환 | 삭제 | 삽입 |'
    L.append(hdr.replace('|  |', '|'))
    L.append('|' + '---|' * (hdr.count('|') - 1))
    for name, n, c, cnd, tot, per in rows:
        cols = [name, str(n), f'{c:.1f}%', f'{cnd:.1f}%'] + ([f'{per[s]:.1f}%' for s in speakers] if split else []) + [str(tot[1]), str(tot[2]), str(tot[3])]
        L.append('| ' + ' | '.join(cols) + ' |')
    L.append('')
    for name, d in notes:
        L.append(f'**{name}** 정답과 다른 곳 (정답 → STT, 많은 순)')
        L.append('')
        for (r, h), k in d:
            L.append(f'- {r} → {h}' + (f' ({k}회)' if k > 1 else ''))
        L.append('')
    L.append('CER = (치환 + 삭제 + 삽입) / 정답 글자 수. 공백·문장부호는 빼고, 마스킹(*)은 양쪽에서 지웠습니다.' + (' 정답에도 WiseN 마스킹 규칙을 적용했습니다.' if MASK else ' 정답에는 마스킹을 적용하지 않아 마스킹된 숫자는 삭제 오류로 셉니다.'))
    out = '\n'.join(L)
    print(out)
    if a.md:
        with open(a.md, 'w', encoding='utf-8') as f:
            f.write(out + '\n')


if __name__ == '__main__':
    main()
