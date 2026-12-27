# WiseN BMT 데모 설치 안내서

이 문서는 WiseN 데모(상담 지원 화면 + 통합 어드민 + AI 엔진)를 새로 설치하는 방법을 설명한다.

- **A. 개인 PC에 설치** (Windows + Docker Desktop): 그 PC에서만 접속한다.
- **B. 서버에 설치하고 원격 접속**: 브라우저 주소만으로 어디서나 접속한다. BMT 서빙 서버(Gemma 4·BGE-M3가 있는 서버)에 함께 올리는 경우를 기준으로 쓴다.
- **C. 서버 권한 없이 원격 접속이 급할 때** (사설 VPN)

## 0. 구성

```
브라우저 ──▶ app :8080 (웹·백엔드·PostgreSQL) ──▶ ai-engine :8000 ──▶ Gemma 4(vLLM) · BGE-M3 (BMT 서빙 서버)
                    │                               └─▶ Qdrant (지식 벡터)
                    └─▶ POC 상담 분석 서버 (STT·분류·요약, 선택)
```

컨테이너 4개(app, ai-engine, db, qdrant)를 `deploy/bmt/docker-compose.yml` 하나로 띄운다. GPU는 쓰지 않는다. 밖으로 여는 포트는 app 8080 하나이고, 그것도 그 컴퓨터 안(127.0.0.1)에서만 열린다.

### 키와 설정이 있는 곳

| 항목 | 어디에 넣나 | 새로 설치할 때 |
|---|---|---|
| DB 비밀번호, 엔진 인증 키 | `deploy/bmt/.env` | 아무 긴 문자열 |
| Gemma 4(vLLM) 주소·키, BGE-M3 주소·서버용 키 | `deploy/bmt/.env` | BMT 서빙 정보 문서의 값 |
| POC 상담 분석 서버 키 (선택) | `.env` 의 `POC_API_KEY` 또는 화면 | 화면에서 STT·분류·요약 켜기는 따로 |
| Amazon Transcribe 키 (선택) | `.env` 의 `AWS_ACCESS_KEY_ID`·`AWS_SECRET_ACCESS_KEY`·`AWS_REGION` | 실시간 STT 엔진을 Transcribe 로 고를 때만. 필요한 권한: `transcribe:StartStreamTranscriptionWebSocket` |
| POC 기능 선택(STT·분류·요약), 화면에서 바꾼 설정, 통화·QA 기록 | 각 설치의 DB | 옮겨지지 않음. 처음부터 시작 |

키는 `.env` 에만 둔다. `.env` 는 저장소에 올라가지 않는다(.gitignore). 메일·메신저로 보내지 말고, USB 등으로 직접 옮긴다. 화면·브라우저에는 키를 보내지 않는다.

## A. 개인 PC에 설치 (Windows)

### A-1. 준비
- Windows 10/11, 메모리 16GB 권장(최소 8GB), 디스크 여유 20GB
- Docker Desktop: https://www.docker.com/products/docker-desktop 설치 후 실행. 설정 > Resources 에서 메모리 6GB 이상. 재부팅을 요구할 수 있다.
- Git: https://git-scm.com
- 인터넷: 브라우저에서 `https://<BMT 서빙 주소>/vllm/health` 가 열려야 한다.

### A-2. 코드 받기 (PowerShell)
```
git clone https://github.com/ssinalol-lab/wisen-aicc-assistant C:\wisen
```
저장소가 비공개면 GitHub 로그인 창이 뜬다. 로그인이 어렵다면 이미 설치된 PC의 폴더를 통째로 복사해도 된다.

### A-3. 키 넣기
이미 설치된 PC가 있으면 그 PC의 `deploy\bmt\.env` 를 새 PC의 `C:\wisen\deploy\bmt\` 에 복사한다. 처음이면:
```
cd C:\wisen\deploy\bmt
copy .env.example .env
notepad .env
```
| 항목 | 값 |
|---|---|
| DB_PASSWORD | 아무 긴 문자열 |
| ENGINE_API_KEY | 아무 긴 문자열 |
| LLM_BASE_URL / LLM_API_KEY | 서빙 문서의 vLLM 주소(`…/vllm/v1`)와 키 |
| EMB_BASE_URL / EMB_API_KEY | 서빙 문서의 임베딩 주소(`…/v1`)와 서버용 키 |
| POC_API_KEY (선택) | POC 상담 분석 서버 키 |
| AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_REGION (선택) | Amazon Transcribe 를 쓸 때만. 리전 기본 ap-northeast-2 |
| WISEN_STT_* (선택) | WiseN STT 서버에 직접 붙일 때만(.env.example 설명 참고). 보통은 비워 두고 POC 서버 STT 사용 |

저장 후 파일 이름이 `.env.txt` 로 바뀌지 않았는지 확인한다(탐색기 > 보기 > 파일 확장명 표시).

### A-4. 실행
```
cd C:\wisen\deploy\bmt
docker compose up -d --build
docker compose logs -f ai-engine
```
- 처음 빌드는 10~15분.
- 로그에 "KMS 동기화" 가 끝나면 준비 완료(처음 약 2분, 지식 139건 임베딩). `Ctrl+C` 로 로그 보기만 끝낸다.
- 접속: http://localhost:8080 → 상담사 김하늘(A1021) 로그인.

### A-5. 접속 후 설정
- 관리자(S0001)로 로그인 > 통합 어드민 > 시스템 > 엔진 연동 설정.
- POC 서버를 쓸 기능(STT·분류·요약)을 켜고 저장한 뒤 '연결 시험'.
- 켜지 않으면 분류·요약은 WiseN AI 엔진(Gemma 4)이 처리하고, 녹취 파일 STT 는 실제 인식이 아닌 시연용 결과가 나온다.
- 같은 화면의 '실시간 STT 엔진'에서 WiseN STT(기본)와 Amazon Transcribe 중 고른다. 배지는 실제 연결 상태를 보여 준다: 'WiseN STT · ① POC 서버 연결'이 정상, '내장 시뮬레이터 (STT 미연결)'이면 POC STT 가 꺼져 있다.
- WiseN STT 는 POC 서버의 현대이지웰용 STT 사전(업무용어 교정 규칙)이 기본 적용된 결과다. Transcribe 는 사용자 지정 어휘를 비워 둔 기본 상태로 쓴다.
- WiseN STT 는 말하는 도중 자막(partial)이 없어, 송출 음성의 음량으로 말하는 쪽에 점 세 개(…) 말풍선을 띄우고 확정 문장이 오면 바꾼다.

### A-6. 확인
| 확인 | 방법 | 정상 |
|---|---|---|
| 엔진 상태 | 화면 상단 알약 | 'AI 엔진 정상' (마우스를 올리면 엔진별 상태) |
| 실시간 TA·추천 | 상담 지원 > 새 통화 > 고객 문장 입력 | 1초 안에 유형·키워드·지식 추천 |
| 요약·AI QA | 통화 종료 | 요약 2초 안팎, QA 배지가 'WiseN AutoQA (LLM)' 로 바뀜 |
| 녹취 STT | 상담 지원 > [녹취] > "스테레오 · 파일 1개" 또는 "모노 2개 · 상담사 tx + 고객 rx" | 재생하면서 화자별 확정 문장이 1초 안팎으로 올라옴. 모노 2개는 헤더 없는 raw PCM(16bit LE, 8kHz, `…_tx.pcm`·`…_rx.pcm`) |

### A-7. 끄기·업데이트
```
docker compose down            # 끄기 (데이터 유지)
docker compose up -d           # 다시 켜기
docker compose down -v         # DB·벡터까지 지우고 처음부터
git pull                        # 새 버전 받기 (C:\wisen 에서)
docker compose up -d --build   # 새 버전 반영 (deploy\bmt 에서). app·ai-engine 모두 다시 빌드, DB 변경은 시작할 때 자동 적용(Flyway)
```
업데이트 전 DB 백업(권장). 백업 파일은 컨테이너 안에서 만든 뒤 **저장소 밖** 폴더로 꺼낸다. PowerShell 의 `>` 로 받으면 한글이 깨져 복구에 쓸 수 없다.
```
mkdir C:\WiseN백업
docker compose exec db pg_dump -U wisen -Fc -f /tmp/wisen.dump wisen
docker compose cp db:/tmp/wisen.dump C:\WiseN백업\wisen-20261227.dump
```
- 복구: `docker compose cp C:\WiseN백업\wisen-20261227.dump db:/tmp/wisen.dump` → `docker compose exec db pg_restore -U wisen -d wisen --clean --if-exists /tmp/wisen.dump`
- 꺼낸 뒤 컨테이너 안 임시 파일을 지운다: `docker compose exec db rm /tmp/wisen.dump`
- 백업에는 POC 키 설정과 마스킹 전 통화 전사가 들어 있다. 저장소 폴더 안에 두지 말고, 메일·메신저로 보내지 않는다.
시연 중 바꾼 지식·상담유형은 지식 관리 화면의 'BMT 원본으로 복구' 로 되돌린다.

## B. 서버에 설치하고 원격 접속

브라우저 주소만으로 어디서나 접속하는 방법이다. 예: `https://wisen-bmt.<도메인>`. 아래 명령은 Ubuntu 서버 기준이다.

### B-1. 서버 담당자에게 먼저 받을 것
- [ ] SSH 접속 계정과 관리자(sudo) 권한
- [ ] 운영체제(Ubuntu 22.04/24.04 기준으로 씀), Docker 설치 여부
- [ ] 여유 메모리 4GB 이상(권장 6GB), 디스크 20GB 이상 (GPU 는 쓰지 않으므로 vLLM 과 겹치지 않음)
- [ ] 앞단 웹 서버가 서버에 직접 설치된 nginx 인지. 다른 프로그램이거나 Docker 안의 nginx 라면 B-6 설정을 담당자가 맞게 바꿔야 한다
- [ ] 새 주소와 인증서를 추가해도 되는지, 이 서버에 WiseN 을 함께 올려도 되는지 (LLM·STT 와 CPU·메모리를 나눠 씀)
- [ ] 새 주소(예: `wisen-bmt.<도메인>`)를 이 서버 IP 로 연결해 줄 DNS 담당자
- [ ] 접속 제한 방식: 아이디·비밀번호(기본 인증) 또는 허용 IP 목록

SSH 로 접속해 현재 상태를 먼저 본다.
```
cat /etc/os-release | head -3
free -h
df -h /
docker --version
nginx -v
sudo ss -ltnp | grep -E ":(80|443|8080) "
```
마지막 명령에서 8080 을 이미 쓰는 프로그램이 보이면, B-4 에서 `.env` 의 `APP_PORT` 를 8090 처럼 비어 있는 번호로 바꾸고 B-6 설정의 8080 도 같은 번호로 바꾼다.

### B-2. 주소 방식 고르기

| 방식 | 예 | 판단 |
|---|---|---|
| **별도 주소 (권장)** | `https://wisen-bmt.<도메인>` | 기존 STT·LLM API 설정을 건드리지 않는다. DNS 한 줄과 인증서 발급이 필요 |
| 기존 주소의 다른 포트 | `https://<BMT 서빙 주소>:8443` | DNS 가 필요 없다. 방화벽에서 8443 을 열어야 함(12/22 확인: 지금 막혀 있음) |

기존 주소의 443 설정에 끼워 넣는 방식은 쓰지 않는다. STT·LLM API 가 같은 설정을 쓰므로, 잘못 고치면 그 서비스까지 멈춘다.

### B-3. Docker 설치 (이미 있으면 건너뜀)
B-1 에서 `docker --version` 이 정상으로 나왔으면 건너뛴다. LLM 이 쓰는 Docker 를 다시 설치하면 그 서비스가 멈출 수 있다.
```
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER     # 다시 로그인하면 sudo 없이 docker 사용
docker compose version            # v2 이상
```

### B-4. 코드 받기와 키 넣기
```
sudo mkdir -p /opt/wisen && sudo chown $USER /opt/wisen
git clone https://github.com/ssinalol-lab/wisen-aicc-assistant /opt/wisen
cd /opt/wisen/deploy/bmt
cp .env.example .env
nano .env                          # A-3 표와 같은 값 (새로 만들 때는 부록 참고)
```
PC의 `.env` 를 옮기려면 PC에서: `scp deploy\bmt\.env <계정>@<서버>:/opt/wisen/deploy/bmt/.env`

옮긴 뒤 줄바꿈 형식을 맞추고, 다른 사용자가 읽지 못하게 한다.
```
cd /opt/wisen/deploy/bmt
sed -i 's/\r$//' .env
chmod 600 .env
```
서버 안에서 LLM 주소가 열리는지 확인한다. 200 이 나와야 한다.
```
curl -s -o /dev/null -w "%{http_code}\n" https://hyundai-ezwell-poc.wisenstt.com/vllm/health
```
200 이 아니면 서버가 자기 외부 주소로 접속하지 못하는 환경일 수 있다. 담당자에게 내부 주소를 받아 `.env` 의 `LLM_BASE_URL`·`EMB_BASE_URL` 을 바꾼다.

### B-5. 실행
```
cd /opt/wisen/deploy/bmt
docker compose up -d --build
docker compose logs -f ai-engine   # "KMS 동기화" 끝까지
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8080/   # 200
```
`restart: unless-stopped` 이므로 서버를 재부팅해도 다시 뜬다.

### B-6. 접속 제한과 nginx 설정 (별도 주소 방식)
**꼭 한다.** 시연 로그인은 비밀번호 없이 계정만 고르는 방식이라, 제한 없이 공개하면 주소를 아는 누구나 관리자로 들어온다.

1. DNS 담당자가 `wisen-bmt.<도메인>` A 레코드를 서버 IP 로 연결. 확인: `nslookup wisen-bmt.<도메인>`
2. 필요한 프로그램 설치 (이미 있는 것은 그대로 둔다):
```
sudo apt-get update
sudo apt-get install -y nginx apache2-utils certbot python3-certbot-nginx
```
3. 접속용 아이디·비밀번호 만들기. 아이디는 bmt, 비밀번호는 안내가 나오면 입력한다(12자 이상 권장):
```
sudo htpasswd -c /etc/nginx/wisen.htpasswd bmt
```
사람을 더 추가할 때는 `-c` 를 뺀다. `-c` 를 넣으면 기존 계정이 지워진다: `sudo htpasswd /etc/nginx/wisen.htpasswd <아이디>`

4. 설정 파일 추가 (기존 설정 파일은 고치지 않는다):
```
sudo cp /opt/wisen/deploy/bmt/nginx-wisen-subdomain.conf /etc/nginx/conf.d/wisen.conf
sudo sed -i 's/wisen-bmt.example.com/wisen-bmt.<도메인>/g' /etc/nginx/conf.d/wisen.conf
```
파일 내용(`deploy/bmt/nginx-wisen-subdomain.conf`): 80 포트 server 블록 하나에 기본 인증, `client_max_body_size 100m`, `/` 와 WebSocket `/ws` 를 127.0.0.1:8080 으로 넘기는 설정이 들어 있다. IP 로 막으려면 `auth_basic` 두 줄 대신 `allow <허용 IP>; deny all;` 을 쓴다.

5. 검사하고 적용. 첫 명령에서 `test is successful` 이 나올 때만 다음을 실행한다:
```
sudo nginx -t
sudo systemctl reload nginx
```
6. HTTPS 인증서. **HTTPS 가 적용되기 전에는 브라우저에서 아이디·비밀번호를 입력하지 않는다**(암호화되지 않은 채 전송됨). DNS 가 연결돼 있고 외부에서 80 포트로 접속되어야 발급된다. 이메일과 약관 동의를 묻는다:
```
sudo certbot --nginx -d wisen-bmt.<도메인> --redirect
sudo certbot renew --dry-run      # 자동 갱신 시험
```
certbot 이 인증서를 발급하고 `wisen.conf` 에 HTTPS 설정을 더한다.

포트 방식(8443)이면 `deploy/bmt/nginx-wisen.conf` 를 같은 방법으로 넣고, 방화벽에서 8443 을 연다(`sudo ufw allow 8443/tcp`, 클라우드면 보안 그룹도).

### B-7. 원격 접속 확인
1. 회사 밖 네트워크(예: 휴대폰 데이터)에서 `https://wisen-bmt.<도메인>` 을 연다.
2. 아이디·비밀번호 창이 뜨는지 본다. 창 없이 바로 열리면 접속 제한이 빠진 것이니 B-6 을 다시 본다.
3. 로그인한 뒤 상담사 계정을 고르고 상담 지원 화면을 연다.
4. "새 통화 (직접 입력)"에서 고객 말을 입력해 감정과 추천 지식이 실시간으로 바뀌는지 본다.
5. 기존 LLM 주소(`https://hyundai-ezwell-poc.wisenstt.com/vllm/health`)도 그대로 열리는지 확인한다.
6. A-5(엔진 연동 설정), A-6(확인)을 그대로 한다. 새로 설치한 WiseN 은 빈 상태로 시작한다. 기존 PC 의 통화 기록, QA 결과, 화면에서 바꾼 설정은 옮겨지지 않는다. "① POC 상담 분석 서버"에는 **서버용** API Key 를 넣는다(웹 전용 키가 아님).

### B-8. 운영
- 상태: `docker compose ps` / 오류 기록: `docker compose logs --tail 100 app ai-engine`
- `.env` 를 바꾼 뒤 적용: `docker compose up -d`
- 업데이트: `cd /opt/wisen && git pull && cd deploy/bmt && docker compose up -d --build` (먼저 A-7 방식으로 DB 를 저장소 밖에 백업)
- 다시 켜거나 새 버전을 적용하면 진행 중인 통화는 사라진다. 시연 중에는 피한다.
- 서버·PC 를 재부팅하면 Docker 가 켜질 때 WiseN 도 다시 뜬다. PC 에서는 Docker Desktop 이 실행되어 있어야 한다.
- 같은 서버에 접속한 사람은 모두 같은 데이터를 본다.
- **`docker compose down -v` 는 통화 기록과 설정을 모두 지운다.** 되돌릴 수 없으니 처음부터 다시 시작할 때만 쓴다.
- (선택) 같은 서버라면 LLM·임베딩을 서버 안쪽 주소로 부를 수도 있다. 서버 담당자에게 vLLM·임베딩 내부 포트를 받고, compose 의 ai-engine 에 `extra_hosts: ["host.docker.internal:host-gateway"]` 를 넣은 뒤 `.env` 주소를 `http://host.docker.internal:<포트>/…` 로 바꾼다. 바꾸지 않고 지금 https 주소를 그대로 써도 동작한다.

### B-9. 서버에서 WiseN 을 빼려면
WiseN 설정만 내리므로 기존 LLM·STT 주소에는 영향이 없다. 설정 파일은 지우지 않고 이름만 바꿔 둔다.
```
cd /opt/wisen/deploy/bmt && sudo docker compose down
sudo mv /etc/nginx/conf.d/wisen.conf /etc/nginx/conf.d/wisen.conf.off
sudo nginx -t && sudo systemctl reload nginx
```

### B-10. 공개 전 보안 점검
- [ ] 새 주소를 열면 아이디·비밀번호 창이 먼저 나온다 (또는 허용한 IP 에서만 열린다).
- [ ] 주소가 `https://` 로 시작하고 인증서 경고가 없다.
- [ ] 외부에서 `http://<서버 IP>:8080` 이 열리지 않는다.
- [ ] 서버의 `.env` 권한이 600 이다.
- [ ] GitHub 저장소 공개 여부를 정했다. 지금은 로그인 없이 누구나 볼 수 있고, 비공개로 바꾸면 A-2·B-4 에서 GitHub 로그인이 필요하다.
- [ ] 실제 고객 개인정보가 담긴 녹취를 올려도 되는지 담당 부서에 확인했다.
- [ ] BMT 가 끝나면 WiseN 을 내리고 접속 계정을 없앤다.

## C. 서버 권한 없이 원격 접속이 급할 때 (사설 VPN)

설치된 PC에 Tailscale(https://tailscale.com) 같은 사설 VPN 을 깔면, 같은 VPN 에 등록한 기기에서만 그 PC 의 WiseN 에 접속할 수 있다.

1. 설치된 PC와 접속할 기기에 Tailscale 설치, 같은 계정으로 로그인.
2. app 포트가 127.0.0.1 에만 열려 있으므로, PC 에서 VPN 쪽으로 넘겨준다: `tailscale serve --bg 8080`
3. 다른 기기에서 Tailscale 이 알려준 `https://<PC 이름>.<tailnet>.ts.net` 으로 접속.

PC 가 계속 켜져 있어야 하고, 회사 보안 정책상 써도 되는지 먼저 확인한다.

## 문제 해결

| 증상 | 원인·조치 |
|---|---|
| `DB_PASSWORD 를 .env 에 넣으세요` | `.env` 가 없거나 이름이 `.env.txt`. A-3 확인 |
| 상단 알약이 'AI 엔진 정상' 이 아니고 규칙 엔진 | `docker compose logs ai-engine` 에서 401(키 틀림)·연결 실패(서빙 주소 접속 불가) 확인 |
| 처음 몇 분 지식 추천이 비어 있음 | KMS 동기화 중. 로그에서 끝날 때까지 기다림 |
| AI QA 가 '규칙 채점 · 상담사 발화가 없어 AI 채점 불가' | 모노 녹취이거나 상담사 발화가 없음. 고객·상담사가 좌우로 나뉜 스테레오 녹취 사용 |
| 녹취 STT 결과가 대본과 똑같음 | POC STT 를 켜지 않음. A-5 |
| 동시 시연 시 결과가 규칙으로 바뀜 | 동시 통화가 많아 TA 1.5초 제한 초과. 1~2건씩 시연 |
| 엔진 연동 설정 배지가 '내장 시뮬레이터 (STT 미연결)' | POC 키가 없거나 STT 를 켜지 않음. A-5 |
| 단독 HTML 에서 POC 서버 연결 실패 | Claude 앱 미리보기 안에서는 외부 접속이 막힌다. 파일을 Edge·Chrome 으로 직접 열고, 웹 전용 키를 넣는다 |
| Docker Hub 429 (이미지 받기 제한) | 잠시 뒤 다시, 또는 `docker login` |
| `failed to connect to the docker API` | Docker Desktop 이 꺼져 있음. 실행하고 완전히 켜진 뒤 다시 |
| `port is already allocated` | 8080 을 다른 프로그램이 씀. `.env` 의 `APP_PORT` 를 바꾸고, 서버에서는 nginx 설정 번호도 바꿈 |
| 새 주소에서 502 Bad Gateway | WiseN 이 꺼져 있거나 포트 번호가 다름. `sudo docker compose ps` |
| 접속은 되지만 실시간으로 바뀌지 않음 | nginx 설정에 `location /ws` 가 빠짐 |
| 인증서 발급 실패 | `nslookup` 으로 새 주소가 서버 IP 를 가리키는지, 80 포트가 외부에 열려 있는지 확인 |
| 녹취 업로드 때 413 | nginx 설정에 `client_max_body_size 100m` 이 있는지 확인 |
| 임베딩 403 | `EMB_API_KEY` 에 웹 전용 키를 넣음. 서버용 키로 바꿈 |

## 부록. `.env` 를 새로 만들 때
- `DB_PASSWORD`: 직접 정한 긴 문자열(영문·숫자 32자 이상 권장). 처음 실행한 뒤에는 바꾸지 않는다.
- `ENGINE_API_KEY`: 직접 정한 다른 긴 문자열.
- `EMB_API_KEY`: 담당자에게 받은 BGE-M3 **서버용** 키(웹 전용 키는 403).
- `APP_PORT`: 8080 (이미 쓰고 있으면 다른 번호).
