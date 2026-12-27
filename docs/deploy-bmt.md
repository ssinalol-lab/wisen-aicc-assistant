# WiseN 실시간 확인용 배포 (PC·BMT 서버 공통)

웹·백엔드(app), AI 엔진(ai-engine), Qdrant, PostgreSQL 을 `deploy/bmt/docker-compose.yml` 하나로 띄운다.
AI 엔진이 BMT 서빙 서버의 Gemma 4(vLLM)와 BGE-M3 를 직접 부르므로, 통화 화면에서 직접 입력한 문장도
실시간 TA·유형 분류·지식 추천·추천 답변·요약·AI QA 가 실제 엔진으로 처리된다.

```
브라우저 ──▶ app :8080 (웹·백엔드, PostgreSQL) ──▶ ai-engine :8000 ──▶ vLLM gemma-4-26b / BGE-M3 (BMT 서빙 서버, HTTPS)
                                                     └─▶ Qdrant
```

## 1. 준비
- Docker (Windows·Mac 은 Docker Desktop, 메모리 6GB 이상 할당 권장)
- 이 저장소 (`git clone https://github.com/ssinalol-lab/wisen-aicc-assistant`)
- BMT 서빙 정보 문서의 vLLM 주소·키, BGE-M3 주소·서버용 키
- 실행하는 PC·서버에서 BMT 서빙 주소로 HTTPS 접속이 되어야 한다 (`curl https://<서빙 주소>/vllm/health`)

## 2. 키 넣기
```
cd deploy/bmt
cp .env.example .env      # Windows PowerShell: copy .env.example .env
```
`.env` 를 열어 채운다. `.env` 는 .gitignore 에 있어 저장소에 올라가지 않는다.

| 항목 | 값 |
|---|---|
| DB_PASSWORD | 아무 긴 문자열 |
| ENGINE_API_KEY | 아무 긴 문자열 (백엔드↔엔진 인증, 밖에 줄 일 없음) |
| LLM_BASE_URL / LLM_API_KEY | 서빙 문서의 vLLM 주소(`…/vllm/v1`)와 키 |
| EMB_BASE_URL / EMB_API_KEY | 서빙 문서의 임베딩 주소(`…/v1`)와 서버용 키 |
| POC_API_KEY (선택) | POC 상담 분석 서버 키 (STT·분류·요약 켜기는 화면에서) |
| AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_REGION (선택) | 실시간 STT 엔진을 Amazon Transcribe 로 고를 때만 |

키는 브라우저로 보내지 않는다. 엔진 서버 안에서만 쓴다.

## 3. 실행
```
docker compose up -d --build
docker compose logs -f ai-engine     # "KMS 동기화" 끝날 때까지 (처음 약 2분: 지식 139건 임베딩)
```
- 처음 빌드는 10~15분 (프런트·백엔드·파이썬 이미지).
- 준비 확인: `docker compose exec ai-engine python -c "import urllib.request;print(urllib.request.urlopen('http://localhost:8000/health').read())"` → `"index":"ready"`, `"llm":"ok"`.
- 접속: http://localhost:8080 → 상담사 김하늘(A1021) 로그인 → 상담 지원. 시나리오 재생 또는 아래 발화 입력칸에 직접 입력.
- 통합 어드민 > 연동 현황 에서 AI 엔진 호출 수·지연·오류를 본다.

## 4. 확인할 것 (12/22 실측 참고)
| 기능 | 언제 | 실측 |
|---|---|---|
| 실시간 TA·유형 분류 | 고객 발화마다 | 0.3~0.6초 |
| 지식 추천 | 유형 분류 후 | 0.3초 |
| 추천 답변 (RAG + Gemma 4) | 추천 지식 확정 후 | 0.7~2초 |
| AI Summary | 통화 종료 직후 | 0.9~2초 |
| AI QA | 요약 후 | 규칙 점수 먼저, Gemma 4 점수 1.7~3.4초 뒤 |

동시 통화가 많으면(예: 13건 4배속) TA 가 1.5초 제한을 넘겨 규칙 결과로 넘어간다. 시연은 1~2건씩.

## 5. 끄기·초기화·업데이트
```
mkdir -p ~/wisen-backup && docker compose exec db pg_dump -U wisen -Fc -f /tmp/wisen.dump wisen && docker compose cp db:/tmp/wisen.dump ~/wisen-backup/wisen.dump && docker compose exec db rm /tmp/wisen.dump   # 업데이트 전 백업 (저장소 밖)
git pull && docker compose up -d --build   # 새 버전 반영 (app·ai-engine, DB 변경은 자동 적용)
docker compose down          # 데이터 유지
docker compose down -v       # DB·벡터 모두 지우고 처음부터
```
시연 중 바꾼 지식·상담유형은 지식 관리 화면의 'BMT 원본으로 복구' 로 되돌린다.

## 6. BMT 서버에 올릴 때
- 같은 명령으로 띄우고, app 포트(127.0.0.1:8080)를 nginx 로 HTTPS 공개한다. 별도 주소는 `deploy/bmt/nginx-wisen-subdomain.conf`, 포트 방식은 `deploy/bmt/nginx-wisen.conf` (`/ws` WebSocket 포함). 절차는 install-guide.md B-6.
- 시연 로그인은 비밀번호 없는 계정 선택이므로 nginx 기본 인증이나 IP 허용 목록을 반드시 건다.
