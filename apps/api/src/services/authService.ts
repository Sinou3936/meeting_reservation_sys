import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@app/db";
import { Redis } from "ioredis";
import { z } from "zod";
import { isAdmin } from "./approvalService";
import { ServiceError } from "./reservationService";
import { ensureSlackUser, slackUserSchema, type SlackUserInput } from "./userService";

// 웹 로그인: Slack 봇이 1회용 링크를 DM으로 보내고, 웹에서 세션 토큰으로 교환한다.
const LOGIN_TTL_SECONDS = 5 * 60;
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export const loginLinkSchema = slackUserSchema;
export const loginTokenSchema = z.object({ token: z.string().min(1).max(200) });

let client: Redis | undefined;
function redis() {
  if (!client) {
    client = new Redis(process.env.REDIS_URL ?? "redis://localhost:6379");
    client.on("error", (e) => console.error("인증용 Redis 오류", e.message));
  }
  return client;
}

const newToken = () => randomBytes(32).toString("base64url");
// Redis를 들여다봐도 토큰을 그대로 쓸 수 없도록 해시를 키로 저장한다
const key = (kind: "login" | "session", token: string) =>
  `auth:${kind}:${createHash("sha256").update(token).digest("hex")}`;

export async function createLoginLink(input: SlackUserInput) {
  const user = await ensureSlackUser(input);
  const token = newToken();
  await redis().set(key("login", token), user.id, "EX", LOGIN_TTL_SECONDS);

  const base = (process.env.WEB_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  return { url: `${base}/login?token=${token}`, expiresInMinutes: LOGIN_TTL_SECONDS / 60 };
}

export async function createSession(loginToken: string) {
  // 읽으면서 바로 지워 한 번만 사용할 수 있게 한다
  const userId = await redis().getdel(key("login", loginToken));
  if (!userId) throw new ServiceError("NOT_FOUND", "만료되었거나 이미 사용한 로그인 링크입니다.");

  const sessionToken = newToken();
  await redis().set(key("session", sessionToken), userId, "EX", SESSION_TTL_SECONDS);
  return { sessionToken, maxAgeSeconds: SESSION_TTL_SECONDS };
}

// 관리자 여부는 세션에 저장하지 않고 매번 확인한다 (설정이 바뀌면 바로 반영)
export async function getSessionUser(sessionToken: string) {
  const userId = await redis().get(key("session", sessionToken));
  if (!userId) return null;
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return null;
  return { userId: user.id, slackId: user.slackId, isAdmin: isAdmin(user.slackId) };
}

export async function deleteSession(sessionToken: string) {
  await redis().del(key("session", sessionToken));
}
