# 회의실 예약 에이전트

Slack 봇과 웹에서 자연어로 회의실을 예약하는 AI 에이전트 서비스.

## 핵심 기능
- Claude tool use로 예약 조회 / 생성 / 취소
- HITL(사람 승인): 승인이 필요한 예약은 Slack 버튼으로 승인 / 거절
- 노쇼 자동 반납: 시작 후 체크인이 없으면 예약을 취소하고 방을 반납 (Redis 지연 작업)
- 반응형 웹: 예약 현황과 승인 페이지

## 구조 (npm workspaces 모노레포)
- `apps/api`: Node.js + TypeScript (Express). 에이전트 루프, 예약 API, 노쇼 작업
- `apps/slack`: Slack 봇 (Bolt). 메시지를 api로 전달, 승인 버튼 처리
- `apps/web`: Next.js (App Router). 반응형 웹
- `packages/db`: Prisma 스키마와 PrismaClient (`@app/db`)
- `eval/`: 에이전트 평가 데이터(`golden.jsonl`)와 실행 스크립트

패키지 이름은 `@app/api`, `@app/slack`, `@app/web`, `@app/db`로 통일한다.

## 인프라
- PostgreSQL 16, Redis 7 (`docker-compose.yml`)
- 환경변수는 `.env.example`을 복사해 `.env`로 사용. `.env`는 커밋하지 않는다.

## 자주 쓰는 명령 (루트에서)
- `npm install`: 전체 의존성 설치
- `docker compose up -d`: DB, Redis 실행
- `npm run db:generate`, `npm run db:migrate`: Prisma
- `npm run dev:api`, `npm run dev:slack`, `npm run dev:web`

## 작업 규칙
- 코드 주석은 한국어로만 작성한다.
- 여러 파일에 영향을 주는 변경은 코드 전에 접근 방식(3줄 이내)과 변경 파일 목록을 먼저 제시하고 확인받는다.
- 단순 버그 수정이나 함수 1개 요청은 바로 작성한다.
- 왜 그렇게 작성했는지 핵심만 간단히 설명한다.
- TypeScript 설정은 루트 `tsconfig.base.json`을 상속한다 (`module`, `moduleResolution`: `Node16`). 상대 경로 import에 확장자가 필요하면 추가한다.
- 에이전트 tool 입력은 zod로 검증한다. 예약 생성과 취소는 DB 트랜잭션 안에서 처리하고, 같은 방 시간대 중복은 막는다.
- 승인 없이 되돌릴 수 없는 동작(예약 확정, 취소)은 사용자 확인 단계를 거친다.
- API 키와 토큰은 코드, 로그, 커밋에 넣지 않는다.
