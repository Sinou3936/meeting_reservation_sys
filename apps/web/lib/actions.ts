"use server";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { api, ApiError } from "./api";
import { getSessionToken, requireUser, SESSION_COOKIE } from "./session";

// 서버 액션은 직접 POST로도 호출할 수 있으므로 매번 세션을 다시 확인한다.
// 사용자 ID는 폼 값이 아니라 세션에서 가져온다.
export type ActionState = { error?: string };

const field = (form: FormData, name: string) => encodeURIComponent(String(form.get(name) ?? ""));

async function run(task: () => Promise<unknown>): Promise<ActionState> {
  try {
    await task();
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    console.error("서버 액션 실패", e);
    return { error: "처리하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  refresh();
  return {};
}

export async function approveReservation(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  return run(() => api(`/approvals/${field(form, "id")}/approve`, { method: "POST", body: { slackId: user.slackId } }));
}

export async function rejectReservation(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  return run(() => api(`/approvals/${field(form, "id")}/reject`, { method: "POST", body: { slackId: user.slackId } }));
}

export async function cancelMyReservation(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  return run(() => api(`/reservations/${field(form, "id")}/cancel`, { method: "POST", body: { userId: user.userId } }));
}

export async function checkInMyReservation(_: ActionState, form: FormData): Promise<ActionState> {
  const user = await requireUser();
  return run(() => api(`/reservations/${field(form, "id")}/check-in`, { method: "POST", body: { userId: user.userId } }));
}

export async function login(_: ActionState, form: FormData): Promise<ActionState> {
  let session: { sessionToken: string; maxAgeSeconds: number };
  try {
    session = await api("/auth/sessions", { method: "POST", body: { token: String(form.get("token") ?? "") } });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    console.error("로그인 실패", e);
    return { error: "로그인하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }

  (await cookies()).set(SESSION_COOKIE, session.sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    // https로 접속한 경우에만 secure를 켠다 (로컬은 http)
    secure: (await headers()).get("x-forwarded-proto") === "https",
    path: "/",
    maxAge: session.maxAgeSeconds,
  });
  redirect("/");
}

export async function logout() {
  const token = await getSessionToken();
  if (token) await api("/auth/session", { method: "DELETE", token }).catch((e) => console.error("로그아웃 실패", e));
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
