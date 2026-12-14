import express from "express";
import { reservationsRouter } from "./routes/reservations";

const app = express();
app.use(express.json());
app.use(reservationsRouter);

// 상태 확인용 엔드포인트
app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const port = Number(process.env.API_PORT ?? 4000);
app.listen(port, () => {
  console.log(`api 서버 실행: http://localhost:${port}`);
});
