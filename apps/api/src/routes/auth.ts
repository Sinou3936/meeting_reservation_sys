import { Router, type Request } from "express";
import {
  createLoginLink,
  createSession,
  deleteSession,
  getSessionUser,
  loginLinkSchema,
  loginTokenSchema,
} from "../services/authService";
import { handle } from "./http";

export const authRouter = Router();

const bearer = (req: Request) => /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];

// Slack 봇이 호출한다. 링크는 반드시 본인에게 DM으로만 전달해야 한다.
authRouter.post(
  "/auth/login-links",
  handle(async (req, res) => {
    const input = loginLinkSchema.parse(req.body);
    res.status(201).json(await createLoginLink(input));
  }),
);

// 웹 서버가 로그인 토큰을 세션 토큰으로 교환한다
authRouter.post(
  "/auth/sessions",
  handle(async (req, res) => {
    const { token } = loginTokenSchema.parse(req.body);
    res.status(201).json(await createSession(token));
  }),
);

authRouter.get(
  "/auth/session",
  handle(async (req, res) => {
    const token = bearer(req);
    const user = token ? await getSessionUser(token) : null;
    if (!user) {
      res.status(401).json({ error: "UNAUTHENTICATED", message: "로그인이 필요합니다." });
      return;
    }
    res.json(user);
  }),
);

authRouter.delete(
  "/auth/session",
  handle(async (req, res) => {
    const token = bearer(req);
    if (token) await deleteSession(token);
    res.status(204).end();
  }),
);
