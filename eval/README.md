# 에이전트 평가

`golden.jsonl`의 요청 → 에이전트가 만든 확인 요청 종류(create/cancel/none)와 요약, 답변 내용을 규칙으로 검사한다.

- 사전 준비: `docker compose up -d`, `npm run db:generate`, `.env`의 `ANTHROPIC_API_KEY`
- 실행: `npm run eval` (소수만: `npm run eval -- --limit 5`, 분류만: `npm run eval -- --id conflict`)
- 평가는 전용 DB만 쓴다. 개발 DB와 같은 서버의 `<DB 이름>_eval`(예: `reservation_eval`)이며, 없으면 만들고 마이그레이션과 회의실 A/B/C 시드까지 자동으로 적용한다.
- 다른 DB를 쓰려면 `EVAL_DATABASE_URL`을 지정한다. 평가가 예약을 모두 지우므로 DB 이름이 `_eval`로 끝나지 않으면 실행을 거부한다.
- 평가용 사용자(`U_EVAL_ME`, `U_EVAL_OTHER`)와 고정 예약(내일 회의실 A 10시 / 회의실 C 15시)을 매번 만들고, 끝나면 평가용 DB의 예약을 지운다.
- 결과는 `eval/results/*.json`에 저장된다 (커밋하지 않음).
