// api 서버 호출 래퍼. 에이전트 응답에 시간이 걸릴 수 있어 타임아웃을 넉넉히 둔다.
const API_URL = process.env.API_URL ?? "http://localhost:4000";
const TIMEOUT_MS = 120_000;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type PendingItem = { id: string; kind: "create" | "cancel"; summary: string };
export type ChatResult = { reply: string; pending: PendingItem[] };
export type DecisionResult = { status: "executed" | "rejected"; kind: "create" | "cancel"; summary: string };

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? "UNKNOWN", data.message ?? `api 요청 실패 (${res.status})`);
  }
  return data as T;
}

export type ApprovalResult = {
  approvalId: string;
  status: "APPROVED" | "REJECTED";
  reservationId: string;
  summary: string;
  requesterSlackId: string;
};

export const approveRequest = (approvalId: string, slackId: string) =>
  post<ApprovalResult>(`/approvals/${encodeURIComponent(approvalId)}/approve`, { slackId });

export const rejectApproval = (approvalId: string, slackId: string) =>
  post<ApprovalResult>(`/approvals/${encodeURIComponent(approvalId)}/reject`, { slackId });

export type CheckInResult = { reservationId: string; summary: string; requesterSlackId: string };

export const checkIn = (reservationId: string, userId: string) =>
  post<CheckInResult>(`/reservations/${encodeURIComponent(reservationId)}/check-in`, { userId });

// 웹 로그인용 1회용 링크를 발급한다
export const createLoginLink = (slackId: string) =>
  post<{ url: string; expiresInMinutes: number }>("/auth/login-links", { slackId });

// Slack 사용자 ID에 해당하는 DB 사용자를 가져온다 (없으면 api가 생성)
export const ensureUser = (slackId: string) => post<{ id: string }>("/users/slack", { slackId });

export const chat = (params: { conversationId: string; userId: string; message: string }) =>
  post<ChatResult>("/agent/chat", params);

export const confirmAction = (actionId: string, userId: string) =>
  post<DecisionResult>("/agent/confirm", { actionId, userId });

export const rejectAction = (actionId: string, userId: string) =>
  post<DecisionResult>("/agent/reject", { actionId, userId });
