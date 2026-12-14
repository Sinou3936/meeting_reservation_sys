import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { api, ApiError, type SessionUser } from "./api";

export const SESSION_COOKIE = "session";

export async function getSessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

// 한 번의 렌더링 안에서는 한 번만 조회한다
export const getUser = cache(async (): Promise<SessionUser | null> => {
  const token = await getSessionToken();
  if (!token) return null;
  try {
    return await api<SessionUser>("/auth/session", { token });
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    throw e;
  }
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}
