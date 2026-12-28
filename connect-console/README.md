# WiseN 통합관리콘솔

Amazon Connect 콜 인프라의 통계, 대시보드, 이벤트, 모니터링, 통화이력을 한 화면에서 보고, BI 도구처럼 항목을 골라 보고서를 만드는 웹입니다.
Agent Assist 앱과 따로 실행되며, 필요하면 합칠 수 있게 이름을 나눠 두었습니다.

지금 상태: 화면과 서버는 모의 데이터로 끝까지 동작합니다. 실제 Amazon Connect 연결 코드도 들어 있지만 **실제 인스턴스에는 아직 붙여 보지 않았습니다.** AWS 문서의 응답 모양을 흉내 낸 서버로만 확인했습니다.

## 화면

| 메뉴 | 내용 |
|---|---|
| 통합 대시보드 | 대기 고객, 수신 가능 상담사, 서비스레벨, 응답률, 업무 단계별 상태, 켜진 알림 |
| 실시간 모니터링 | 상담그룹·상담사 상태와 경과 시간, 감청·통화 개입 |
| 업무 단계별 상태 | 대표번호마다 회선 → IVR → 대기 → 상담사 → 녹취 → AICC 분석을 정상·경고·장애로 표시 |
| 이벤트·알림 | 알림 이력과 확인, 이벤트 기록, 알림 기준과 서비스레벨 목표 편집 |
| 통화이력 | 조건 검색, 통화 1건의 진행 순서, 같은 고객의 최근 통화, Excel·CSV |
| 콜 통계 | 표준 보고서 22종. 기간·센터·상담그룹·비교 기간·산식 기준을 바꿔 봄 |
| 리포트 만들기 | 기준 항목 20개와 지표를 행·열·값·필터에 끌어다 놓기, 그래프 8종, 저장·공유, 눌러서 더 나눠 보기 |
| 내 대시보드 | 보고서를 모아 배치 |
| 지표 정의서 | 모든 화면이 함께 쓰는 산식 (`backend/src/main/resources/catalog.json`) |

## 실행

Java 21, Maven, Node 20 이상이 필요합니다.

```bash
tools/build.sh                                             # 화면을 묶어 jar 하나로
java -jar backend/target/wisen-connect-console-0.1.0.jar   # http://localhost:8090
```

처음 켤 때 모의 상담 기록 약 31만 건을 만드느라 20초쯤 걸립니다. 업무시간이 아니면 가장 가까운 근무일 14:24부터 재현합니다.

화면을 고칠 때는 서버를 켠 채 `cd frontend && npm install && npm run dev` (http://localhost:5190).

서버 없이 여는 HTML 파일 하나로 만들려면 `tools/build-offline.sh 결과.html`.

## 설정 (환경 변수)

| 이름 | 뜻 | 기본 |
|---|---|---|
| `CC_SOURCE` | `sim` 모의 데이터, `connect` 실제 Amazon Connect | `sim` |
| `CC_DB_URL`, `CC_DB_USER`, `CC_DB_PASSWORD` | 통계 DB. 운영은 PostgreSQL | 파일형 H2 |
| `CC_DEMO_LOGIN` | 계정 고르기 로그인. 운영에서는 `false` | `true` |
| `CC_CONNECT_REGION`, `CC_CONNECT_INSTANCE_ID` | 리전과 인스턴스 ID | `ap-northeast-2` |
| `CC_CONNECT_CTR_STREAM` | 상담 기록(CTR) Kinesis Data Stream 이름 | 없음 |
| `CC_CUSTOMER_SALT` | 고객 번호를 단방향 값으로 바꾸는 비밀 값. 없으면 재인입·FCR을 계산하지 않음 | 없음 |
| `CC_CCP_URL` | 감청 때 여는 관리자 소프트폰 주소 | 없음 |
| `CC_TEAMS_WEBHOOK` | 알림을 보낼 Teams 주소 | 없음 |
| `CC_HOOK_KEY` | CloudWatch·와탭 경보 수신 키 (`POST /api/cc/hooks/health`, `X-Hook-Key`) | 없음(수신 막음) |
| `CC_ASSIST_URL` | 통화이력에서 Agent Assist를 여는 주소. `{contactId}`를 바꿔 넣음 | 없음 |

AWS 키는 설정 파일에 두지 않습니다. 서버의 IAM 역할을 씁니다.

## 실제 Amazon Connect에 붙이기

1. 인스턴스에서 상담 기록 데이터 스트리밍을 Kinesis Data Stream으로 켭니다.
2. 서버 IAM 역할에 권한을 줍니다: `connect:GetCurrentMetricData`, `GetCurrentUserData`, `SearchQueues`, `SearchUsers`, `ListUserHierarchyGroups`, `DescribeUserHierarchyGroup`, `ListRoutingProfiles`, `MonitorContact`, `kinesis:ListShards`, `GetShardIterator`, `GetRecords`.
3. 사용자 계층은 1단계를 센터, 마지막 단계를 팀으로 둡니다. 큐에는 `center`, `dnis` 태그를 답니다.
4. 흐름에서 상담 속성을 기록합니다: `ivrStage`(마지막 IVR 단계), `dnisName`(대표번호 이름), `consultType`(상담유형), `callbackRequested`.
5. 상담사 상태 이름을 휴식·식사·교육·이석·업무로 만듭니다. 모르는 이름은 업무로 셉니다.
6. 감청할 관리자의 Amazon Connect 사용자 ID를 `cc_account.connect_user_id`에 넣습니다.
7. `CC_SOURCE=connect`로 켜고 연동 상태 화면을 확인합니다.

시험 통화로 확인할 것: 아웃바운드 종료 사유(부재중·통화중·결번)가 기록에 어떻게 남는지, IVR 단계 속성, 통화 품질 점수. AWS 문서상 일반 전화는 상담사 쪽 품질 점수만 나오고 고객 쪽 점수는 앱·웹 통화에만 있습니다.

API 호출 한도(초당 GetCurrentMetricData 5건, GetCurrentUserData 2건) 때문에 서버 안의 수집기 하나가 5초마다 부르고 모든 화면에 나눠 줍니다. 서버를 여러 대 띄우려면 수집기는 한 대에서만 돌게 해야 합니다(아직 넣지 않음).

## 구조

- `TelephonySource`: 콜 인프라 연결부. `SimSource`(모의), `ConnectApiSource`(실제)
- `LiveService`: 수집, 알림 판정, 화면 전송(SSE)
- `ContactStore`: 상담 기록 적재. 같은 기록이 여러 번 와도 한 번만 남기고, 늦게 온 옛 기록은 버림
- `QueryService`: 모든 통계 계산. 조회 범위는 화면 값이 아니라 로그인 계정으로 서버가 정함
- `AlarmEngine`: 지속 시간, 등급 올림, 반복 방지
- `frontend/src/offline/server.ts`: 단독 HTML용 계산. `node tools/check-parity.mjs 데이터.json.gz`로 서버와 숫자를 비교

## Agent Assist와 합칠 때

- 자바 패키지 `com.gsn.wisen.ipcc`, 테이블 `cc_*`, 주소 `/api/cc/*`로 나뉘어 있어 기존 백엔드에 그대로 옮길 수 있습니다. Flyway 파일 번호만 뒤로 맞춥니다.
- 로그인은 `Api.me()` 한 곳에서 정합니다. 기존 SSO 세션의 사용자·역할·센터를 `Account`로 바꿔 주면 됩니다.
- 통화이력에서 상담 내용으로 가는 연결은 `CC_ASSIST_URL`입니다.
- AI 요약·위험·감정 열(`ai_*`)은 실연동에서 비어 있습니다. Agent Assist가 상담 ID로 채워 주는 연결이 필요합니다.

## 아직 없는 것

SSO, 운영 설정 변경(운영시간·안내 멘트 등), 배치 관리, 기존 CTI 통계 조회, Excel DRM, SMS·메일 발송, 전광판.

## 시험

`cd backend && mvn test` (흉내 낸 Amazon Connect·Kinesis 서버로 목록·실시간 값·상담 기록·권한·감청·경보 확인, 알림 판정)
