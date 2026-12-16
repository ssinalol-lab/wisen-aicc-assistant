# 가짜 STT 서버 (연동 시험용)

STT 서버 WebSocket 가이드 v2.0.3 형식(CALLSTART → 음성 패킷 → TEXT → CALLEND)을 흉내 냅니다. 음성을 알아듣지는 않고, 2초 분량마다 정해 둔 문장을 확정 결과로 돌려줍니다.

```bash
cd tools/mock-stt && npm install && npm start          # ws://localhost:18800/stt/stream
cd backend && WISEN_STT_MODE=wisen WISEN_STT_WS_URL=ws://localhost:18800/stt/stream ./mvnw spring-boot:run
```

상담 화면에서 새 통화를 만들고 상담 입력 카드의 "녹취 WAV → STT 실시간 송출"에 8kHz 스테레오 WAV 를 올립니다. 서버 로그에 세션별 패킷 수와 형식 오류 수가 찍힙니다.
