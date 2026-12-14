import express from "express";
import { startNoShowJobs } from "./jobs/noShowQueue";
import { agentRouter } from "./routes/agent";
import { approvalsRouter } from "./routes/approvals";
import { authRouter } from "./routes/auth";
import { reservationsRouter } from "./routes/reservations";
import { usersRouter } from "./routes/users";

const app = express();
app.use(express.json());
app.use(reservationsRouter);
app.use(agentRouter);
app.use(usersRouter);
app.use(approvalsRouter);
app.use(authRouter);

// 상태 확인용 엔드포인트
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const port = Number(process.env.API_PORT ?? 4000);
// api는 요청에 담긴 사용자 ID를 그대로 믿으므로, 기본은 이 PC 안에서만 접속할 수 있게 한다
const host = process.env.API_HOST ?? "127.0.0.1";
app.listen(port, host, () => {
  console.log(`api 서버 실행: http://localhost:${port}`);
  // Redis나 DB가 준비되지 않아도 API는 동작하도록 실패는 로그만 남긴다
  startNoShowJobs().catch((e) => console.error("노쇼 작업 시작 실패", e));
});
