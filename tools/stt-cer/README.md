# STT CER 비교

같은 녹취를 WiseN STT 와 Amazon Transcribe 로 한 번씩 돌린 뒤, 정답 전사와 글자 단위로 비교한다.

```bash
# 1) 마스킹 규칙 (정답에도 같은 마스킹을 적용해야 마스킹된 숫자가 오류로 잡히지 않는다)
curl -s -H 'X-User-Id: S0001' http://localhost:8080/api/v1/admin/mask-rules > mask-rules.json
# 2) 각 STT 로 재생한 통화의 결과
curl -s -H 'X-User-Id: A1021' http://localhost:8080/api/v1/calls/<통화ID>/snapshot > wisen.json
# 3) 비교
python3 tools/stt-cer/cer.py --ref ref.txt --hyp WiseN=wisen.json --hyp Transcribe=aws.json --mask-rules mask-rules.json --md cer.md
```

- 정답(ref.txt): 한 줄에 발화 하나, 앞에 `고객:` / `상담사:`. 숫자는 화면 표기(아라비아 숫자)로 적는다.
- 시연 대본을 음성 합성한 녹취는 대본 JSON(`GET /api/v1/admin/scenarios/{id}` 의 lines)을 그대로 정답으로 쓸 수 있다.
- 결과: CER 전체 · 숫자 제외 · 화자별, 치환/삭제/삽입 수, 정답과 다른 곳 예시.
- 실제 고객 녹취·전사 파일은 저장소에 넣지 않는다.
