# 에이전트 평가

`golden.jsonl`의 요청 → 에이전트가 만든 확인 요청 종류(create/cancel/none)와 요약, 답변 내용을 규칙으로 검사한다.

- 사전 준비: `docker compose up -d`, 마이그레이션과 시드(`npm run seed -w @app/db`, 회의실 A/B/C), `.env`의 `ANTHROPIC_API_KEY`
- 실행: `npm run eval` (소수만: `npm run eval -- --limit 5`, 분류만: `npm run eval -- --id conflict`)
- 평가용 사용자(`U_EVAL_ME`, `U_EVAL_OTHER`)와 고정 예약(내일 회의실 A 10시 / 회의실 C 15시)을 매번 만들고, 끝나면 이 사용자들의 예약만 지운다.
- 결과는 `eval/results/*.json`에 저장된다 (커밋하지 않음).
