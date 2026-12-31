# WiseN 통합관리콘솔

Amazon Connect 콜 인프라의 통계, 대시보드, 이벤트, 모니터링, 통화이력을 한 화면에서 보고, BI 도구처럼 항목을 골라 보고서를 만드는 웹입니다.
Agent Assist 앱과 따로 실행되며, 필요하면 합칠 수 있게 이름을 나눠 두었습니다.

지금 상태: 화면과 서버는 모의 데이터로 끝까지 동작합니다. 실제 Amazon Connect 연결 코드도 들어 있지만 **실제 인스턴스에는 아직 붙여 보지 않았습니다.** AWS 문서의 응답 모양을 흉내 낸 서버로만 확인했습니다.

## 화면

위 메뉴 일곱 칸은 관리자가 일하는 순서이고, 세부 화면은 왼쪽에 나옵니다. 메뉴 구성은 `frontend/src/menu.ts` 한 곳에 있습니다.

| 위 메뉴 | 왼쪽 메뉴 |
|---|---|
| 현황 | 통합 대시보드, 실시간 모니터링, 업무 단계별 상태, 이벤트·알림 |
| 이력 | 통화이력, 문자·알림톡 발송 이력 |
| 통계 | 표준 보고서 32종(주제별로 접힘), 기존 CTI 통계 |
| 인력 | 인력 현황, 콜량 예측, 필요 인원, 근무표, 겸임·스킬별 처리, 휴가, 데이터 연결 |
| 리포트 | 내 대시보드, 저장한 보고서, 보고서 만들기, 지표 정의서 |
| 전광판 | 전광판 화면, TV 연결 |
| 설정 | 설정 한눈에, 상담 운영, 안내·발송, 전화·코드, 고객 관리, 알림(알림 기준 포함), 계정·권한, 시스템(점검·배치·연동 상태) |

`Ctrl+K`로 메뉴 이름을 바로 찾아 갑니다. 권한이 없는 메뉴는 보이지 않습니다.

| 화면 | 내용 |
|---|---|
| 통합 대시보드 | 대기 고객, 수신 가능 상담사, 서비스레벨, 응답률, 업무 단계별 상태, 켜진 알림 |
| 실시간 모니터링 | 상담그룹·상담사 상태와 경과 시간, 감청·통화 개입, 실시간 상담 내용, 코칭 메시지 |
| 업무 단계별 상태 | 대표번호마다 회선 → IVR → 대기 → 상담사 → 녹취 → AICC 분석을 정상·경고·장애로 표시 |
| 이벤트·알림 | 알림 이력과 확인, 이벤트 기록. 알림 기준과 서비스레벨 목표는 설정 메뉴 |
| 통화이력 | 조건 검색, 통화 1건의 진행 순서, 같은 고객의 최근 통화, Excel·CSV |
| 콜 통계 | 표준 보고서 32종(채널, 상담그룹·센터 간 호전환, 통화 품질, 만족도 포함). 기간·센터·상담그룹·비교 기간·산식 기준을 바꿔 봄 |
| 인력 운영 | 예측·실제 콜, 필요·배치 인원, 근무표와 준수율, 겸임 상담사의 스킬별 처리, 휴가 승인 (아래 '인력 운영') |
| 리포트 만들기 | 질문을 골라 시작하거나, 기준 항목 23개와 지표를 끌어다 놓기. 끄는 동안 놓을 자리(나누기·색 구분·조건)가 나타남. 되돌리기, 그래프 8종, 저장·공유, 눌러서 더 나눠 보기 |
| 내 대시보드 | 보고서를 모아 배치 |
| 전광판 | 위젯 13종을 끌어다 놓아 만드는 TV 화면. 여러 화면 자동 전환, 색이 바뀌는 기준, 공지·경고 띠, TV용 주소 |
| 기존 CTI 통계 | 옮겨 온 3년치 통계를 따로 조회 |
| 운영 설정 | 상담그룹, 상담사·스킬, 라우팅, 운영시간, 휴일, 안내 멘트, 공지, 사유코드, 내선, 발신 규칙, VIP, 차단, 만족도 조사, 알림 받는 사람 |
| 계정·권한 | 계정, 부서 |
| 배치·점검 | 배치 실행·중지·재처리, 실행 이력, 일일 점검 |
| 문자·알림톡 | 발송 이력, 템플릿 |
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
| `CC_TRUNK_LINES` | 전화 회선 수. 회선 사용률과 알림에 씀 | `120` |
| `CC_HOOK_KEY` | CloudWatch·와탭 경보 수신 키 (`POST /api/cc/hooks/health`, `X-Hook-Key`) | 없음(수신 막음) |
| `CC_ASSIST_URL` | 통화이력에서 Agent Assist를 여는 주소. `{contactId}`를 바꿔 넣음 | 없음 |
| `CC_CONNECT_ACCESS_URL` | Amazon Connect 관리 화면을 여는 SSO 주소. 예측·근무표 수정 단추에 씀 | 없음 |
| `CC_WFM_DATABASE` | 예측·일정 표를 읽는 Athena 데이터베이스 이름. 비우면 휴가 신청·승인만 됨 | 없음 |
| `CC_WFM_WORKGROUP`, `CC_WFM_OUTPUT` | Athena 작업 그룹, 조회 결과를 둘 S3 주소 | `primary`, 작업 그룹 설정 |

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

## 인력 운영 (WFM)

예측과 일정은 Amazon Connect의 예측·용량 계획·일정 기능이 만들고, 이 콘솔은 그 결과를 보여 줍니다. AWS가 공개한 API로는 예측이나 일정을 만들 수 없습니다. 쓰기가 되는 것은 휴가뿐입니다.

| 화면 | 원천 |
|---|---|
| 콜량 예측 | 분석 데이터 레이크 `short_term_forecasts`, `long_term_forecasts`, `intraday_forecasts` + 상담 기록(실제 콜) |
| 필요 인원 | `schedule_metrics`, `schedule_goals`, `demand_group` |
| 근무표 | `staff_shifts`, `staff_shift_activities`, `shift_profiles`, `shift_rotation_patterns` 등 |
| 겸임·스킬별 처리 | `staff_demand_group`(우선순위) + 상담 기록 |
| 휴가 | ConnectScheduling API `CreateTimeOff`, `ApproveTimeOff`, `RejectTimeOff`, `CancelTimeOff`, `PutTimeOffBalance` + `staff_timeoffs` |
| 인력 현황 | `GetMetricDataV2`(근무 준수), `GetCurrentUserData` |

붙이는 순서

1. 인스턴스에서 예측, 용량 계획, 일정 기능을 켭니다. 이 기능이 들어 있는 요금제가 필요합니다.
2. 기록이 모자라면 데이터 연결 화면에서 과거 콜량 CSV를 받아 Amazon Connect 예측에 올립니다. 기존 CTI 통계도 새 상담그룹에 이어 같은 양식으로 만들 수 있습니다.
3. Amazon Connect에서 예측 그룹, 상담 묶음, 근무조를 만들고 예측과 일정을 게시합니다.
4. 분석 데이터 레이크에서 예측·일정 표를 우리 계정에 공유하고 Athena 데이터베이스(리소스 링크)를 만듭니다.
5. 서버 역할에 권한을 더합니다: `athena:StartQueryExecution`, `GetQueryExecution`, `GetQueryResults`, `StopQueryExecution`, `glue:GetDatabase`, `GetTable`, `GetPartitions`, `lakeformation:GetDataAccess`, 결과 버킷의 S3 읽기·쓰기, `connect:GetMetricDataV2`, `DescribeInstance`, 그리고 ConnectScheduling의 휴가 신청·조회·승인·반려·취소·잔여 변경.
6. `CC_WFM_DATABASE` 등을 넣고 데이터 연결 화면에서 표마다 상태를 확인합니다.

- 분석 데이터는 늦게 들어올 수 있어, 콘솔에서 처리한 휴가는 API 응답을 저장해 두고 더 새로운 쪽을 보여 줍니다.
- '가정해 보기'와 임시 데이터의 필요 인원은 콘솔이 Erlang C로 계산합니다. Amazon Connect의 값과 다를 수 있습니다.
- 실제 인스턴스와 데이터 레이크에는 아직 붙여 보지 않았습니다. 시험은 흉내 낸 AWS 서버로 하며, 데이터 레이크 조회문은 메모리 DB에서 실제로 실행해 봅니다.

## 구조

- `TelephonySource`: 콜 인프라 연결부. `SimSource`(모의), `ConnectApiSource`(실제)
- `LiveService`: 수집, 알림 판정, 화면 전송(SSE)
- `Wfm.Source`: 인력 운영 연결부. `SimWfm`(모의), `ConnectWfm`+`Lake`(실제)
- `ContactStore`: 상담 기록 적재. 같은 기록이 여러 번 와도 한 번만 남기고, 늦게 온 옛 기록은 버림
- `QueryService`: 모든 통계 계산. 조회 범위는 화면 값이 아니라 로그인 계정으로 서버가 정함
- `AlarmEngine`: 지속 시간, 등급 올림, 반복 방지
- `frontend/src/offline/server.ts`: 단독 HTML용 계산. `node tools/check-parity.mjs 데이터.json.gz`로 서버와 숫자를 비교

## Agent Assist와 합칠 때

- 자바 패키지 `com.gsn.wisen.ipcc`, 테이블 `cc_*`, 주소 `/api/cc/*`로 나뉘어 있어 기존 백엔드에 그대로 옮길 수 있습니다. Flyway 파일 번호만 뒤로 맞춥니다.
- 로그인은 `Session.me()` 한 곳에서 정합니다. 기존 SSO 세션의 사용자·역할·센터를 `Account`로 바꿔 주면 됩니다.
- 통화이력에서 상담 내용으로 가는 연결은 `CC_ASSIST_URL`입니다.
- AI 요약·위험·감정 열(`ai_*`)은 실연동에서 비어 있습니다. Agent Assist가 상담 ID로 채워 주는 연결이 필요합니다.

## 전광판

- 편집: 전광판 목록 → 편집. 왼쪽에서 위젯·지표·보고서를 끌어다 놓고, 오른쪽에서 지표, 범위, 색이 바뀌는 기준, 그래프의 행·색·필터를 고릅니다. 저장하면 켜져 있는 TV에 30초 안에 반영됩니다.
- 편집을 돕는 것: 빈 화면의 시작 모양 4종, 놓일 칸 미리 보기, 맞춤선, 위젯 위 도구 모음, 오른쪽 클릭 메뉴, [빈칸 정리](겹침을 풀고 빈칸을 채움), 화면 순서 끌어 바꾸기, 되돌리기.
- TV: 목록의 [TV 주소]로 `?tv=연결키#/wall/…` 주소를 만들어 TV 브라우저에서 엽니다. 키는 조회만 되고, 센터를 정할 수 있으며, 끄면 바로 막힙니다. 운영에서는 HTTPS로만 여세요.
- 외부 시스템: `GET /api/cc/wall-api/metrics` (`X-Wall-Key` 헤더)로 같은 값을 받습니다.

## 디자인

색·글꼴·카드 모양은 Agent Assist와 같은 값을 씁니다(`frontend/src/style.css`의 변수). 움직임은 `frontend/src/motion.css`에 모았고, 컴퓨터에서 '동작 줄이기'를 켜면 모두 꺼집니다.

## 화면은 있지만 임시 데이터로만 도는 것

- 운영 설정(상담그룹, 상담사, 라우팅, 운영시간, 휴일, 멘트, 사유코드, 내선, 발신 규칙): 이 콘솔 안에만 저장됩니다. `CC_SOURCE=connect`에서는 편집을 막아 둡니다. Amazon Connect에 쓰는 API 연결이 필요합니다.
- VIP·차단·만족도 조사·알림 받는 사람: 저장은 되지만 IVR 흐름이 아직 읽지 않습니다. 전화번호는 가려서만 저장하므로 실제 판정에는 단방향 값도 저장해야 합니다.
- 배치 실행·재처리·일일 점검: 흉내만 냅니다. 배치 서버 연결이 필요합니다.
- 문자·메일 알림과 발송 이력: 발송 업체 규격이 필요합니다.
- 채널(채팅·메일), 호전환 대상, 지연·지터·손실, 만족도: 실제 연결에서는 상담 기록을 읽는 코드를 아직 넣지 않아 비어 있습니다.
- 실시간 상담 내용: Contact Lens 실시간 분석을 붙여야 보입니다. 코칭 메시지는 기록만 남기며, 상담사 화면 전달은 Agent Assist와 합친 뒤 됩니다. `MonitorContact` API에는 감청과 개입만 있어 상담사에게만 들리는 귓속말은 이 방식으로 되지 않습니다.
- 기존 CTI 통계: 옮길 자료의 형식을 받은 뒤 `cc_legacy`에 넣습니다.

항목 정의는 `backend/src/main/resources/ops.json` 한 곳에 있고, 화면과 서버 검사가 함께 씁니다.

## 아직 없는 것

SSO, Excel DRM.

## 시험

`cd backend && mvn test` (흉내 낸 Amazon Connect·Kinesis 서버로 목록·실시간 값·상담 기록·권한·감청·경보 확인, 알림 판정, 운영 설정의 권한과 값 검사, TV 연결 키, 인력 운영의 예측·일정 조회와 휴가 처리)
