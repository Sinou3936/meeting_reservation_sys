# 회의실 예약 에이전트

Slack과 웹에서 말하듯이 회의실을 예약하는 AI 에이전트 서비스입니다. 사내(같은 Slack 워크스페이스) 사용을 전제로 합니다.

## 기능

- **자연어 예약**: Slack 멘션이나 웹 채팅으로 예약 조회, 생성, 취소 (Claude tool use)
- **사용자 확인**: 예약과 취소는 확인 버튼을 눌러야 실행
- **관리자 승인**: 모든 새 예약은 승인 대기 상태가 되고, 관리자가 Slack 버튼이나 웹에서 승인 또는 거절 (관리자 본인의 예약도 동일)
- **노쇼 자동 반납**: 시작 시각에 체크인 버튼을 DM으로 보내고, 10분 안에 체크인이 없으면 방을 반납
- **웹**: 예약 현황 시간표, 내 예약(체크인, 취소), 승인 화면, 채팅 예약

## 구조

npm workspaces 모노레포입니다.

| 경로          | 내용                                   |
| ------------- | -------------------------------------- |
| `apps/api`    | Express. 에이전트, 예약 API, 노쇼 작업 |
| `apps/slack`  | Slack 봇 (Bolt, Socket Mode)           |
| `apps/web`    | Next.js (App Router)                   |
| `packages/db` | Prisma 스키마와 클라이언트 (`@app/db`) |
| `eval`        | 에이전트 평가 ([설명](eval/README.md)) |

PostgreSQL 16과 Redis 7을 사용합니다.

## 처음 설치

### 준비물

- Node.js 24 (이 버전에서 개발하고 확인했습니다)
- Docker Desktop
- Anthropic API 키
- 앱을 설치할 수 있는 Slack 워크스페이스

### 1. 의존성과 환경변수

```bash
npm install
cp .env.example .env
```

`.env`를 열어 아래 값을 채웁니다. 필수가 아닌 항목은 필요할 때 추가합니다. `.env`는 커밋하지 않습니다.

| 이름                   | 필수 | 설명                                                                   |
| ---------------------- | ---- | ---------------------------------------------------------------------- |
| `DATABASE_URL`         | 예   | 예시 값 그대로 사용                                                    |
| `REDIS_URL`            | 예   | **`redis://localhost:6379`** `docker-compose.yml`이 6379 포트를 씁니다 |
| `ANTHROPIC_API_KEY`    | 예   | Claude API 키                                                          |
| `SLACK_BOT_TOKEN`      | 예   | `xoxb-`로 시작                                                         |
| `SLACK_APP_TOKEN`      | 예   | `xapp-`로 시작                                                         |
| `ADMIN_SLACK_IDS`      | 예   | 관리자 Slack 사용자 ID. 여러 명은 쉼표로 구분                          |
| `APPROVAL_CHANNEL_ID`  | 예   | 승인 요청을 올릴 채널 ID. 봇을 초대해야 합니다                         |
| `ANTHROPIC_MODEL`      |      | 기본 `claude-sonnet-5-5`                                               |
| `API_PORT`             |      | 기본 `4000`                                                            |
| `API_HOST`             |      | 기본 `127.0.0.1`. 아래 "보안"을 먼저 읽어 주세요                       |
| `API_URL`              |      | Slack 봇과 웹이 부르는 api 주소. 기본 `http://localhost:4000`          |
| `WEB_URL`              |      | 로그인 링크의 주소. 기본 `http://localhost:3000`                       |
| `NOSHOW_GRACE_MINUTES` |      | 체크인 유예 시간(분). 기본 `10`                                        |
| `EVAL_DATABASE_URL`    |      | 평가용 DB 주소. 기본은 `<DB 이름>_eval`                                |

`SLACK_SIGNING_SECRET`은 Socket Mode에서 사용하지 않습니다.

웹은 루트 `.env`를 읽지 않습니다. `API_URL`을 바꿨다면 `apps/web/.env.local`에도 적어 주세요.

### 2. DB와 Redis

```bash
docker compose up -d
npm run db:generate
npm run db:migrate
npm run seed -w @app/db   # 회의실 A(4인), B(8인), C(12인)
```

### 3. Slack 앱

[api.slack.com/apps](https://api.slack.com/apps)에서 **Create New App → From a manifest**를 선택하고 아래 내용을 붙여넣습니다.

```json
{
  "display_information": { "name": "회의실 예약 봇" },
  "features": {
    "bot_user": { "display_name": "reservation-bot", "always_online": false }
  },
  "oauth_config": {
    "scopes": {
      "bot": [
        "app_mentions:read",
        "chat:write",
        "channels:history",
        "groups:history"
      ]
    }
  },
  "settings": {
    "event_subscriptions": {
      "bot_events": ["app_mention", "message.channels", "message.groups"]
    },
    "interactivity": { "is_enabled": true },
    "org_deploy_enabled": false,
    "socket_mode_enabled": true,
    "token_rotation_enabled": false
  }
}
```

1. **Install to Workspace** 후 **OAuth & Permissions**의 `xoxb-` 토큰을 `SLACK_BOT_TOKEN`에 넣습니다.
2. **Basic Information → App-Level Tokens**에서 `connections:write` 스코프로 토큰을 만들어 `SLACK_APP_TOKEN`에 넣습니다.
3. 예약에 쓸 채널과 승인 채널에 봇을 초대합니다. 봇은 초대된 채널에서만 메시지를 받습니다.

## 실행

터미널 3개에서 각각 실행합니다.

```bash
npm run dev:api     # http://localhost:4000
npm run dev:slack
npm run dev:web     # http://localhost:3000
```

`.env`를 바꿨다면 서버를 다시 시작하세요.

## 사용법

### Slack

- `@봇이름 내일 오후 2시부터 1시간 회의실 A 예약해줘`처럼 멘션합니다. 같은 스레드에서는 멘션 없이 이어서 말할 수 있습니다.
- 답변의 **확인** 버튼을 누르면 신청되고, 승인 채널에 승인 요청이 올라갑니다.
- 시작 시각에 오는 DM에서 **체크인**을 누릅니다.

### 웹

1. 채널에서 봇을 멘션하고 `웹`이라고 보냅니다.
2. DM으로 온 링크를 5분 안에 열고 **로그인**을 누릅니다. 링크는 한 번만 쓸 수 있습니다.

기본 설정에서는 링크가 `localhost`라서 서버를 실행한 PC에서만 열립니다.

## 검사

```bash
npm run typecheck
npm run lint -w @app/web
npm run eval        # 실제 Claude API를 호출하므로 비용이 듭니다
```

## 보안

- **api에는 인증이 없습니다.** 요청에 담긴 사용자 ID를 그대로 믿으므로 `API_HOST`를 바꿔 외부에 열지 마세요.
- `docker-compose.yml`은 PostgreSQL(5432)과 Redis(6380)를 모든 네트워크 주소에 열고, 개발용 설정입니다. 공용망이나 서버에서는 `127.0.0.1`로 제한하고 비밀번호를 바꾸세요.
- 토큰과 API 키는 코드, 로그, 커밋에 넣지 않습니다.

## 알려진 제한

- 지금까지 개발 모드로 실행해 왔습니다. api와 Slack 봇의 `build`/`start`를 이용한 운영 배포는 검증하지 않았습니다.
- 대화 기록과 확인 대기 요청은 api 메모리에 있습니다. api를 다시 시작하면 누르지 않은 확인 버튼은 만료됩니다.
- 서버 한 대를 전제로 합니다.
- api가 꺼져 있는 동안에는 체크인 알림과 노쇼 처리가 밀립니다.
