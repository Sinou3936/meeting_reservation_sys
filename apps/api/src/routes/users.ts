import { Router } from "express";
import { ensureSlackUser, slackUserSchema } from "../services/userService";
import { handle } from "./http";

export const usersRouter = Router();

// Slack 사용자 ID로 DB 사용자를 조회하고, 없으면 생성한다
usersRouter.post(
  "/users/slack",
  handle(async (req, res) => {
    const input = slackUserSchema.parse(req.body);
    const user = await ensureSlackUser(input);
    res.json({ id: user.id, slackId: user.slackId, name: user.name });
  }),
);
