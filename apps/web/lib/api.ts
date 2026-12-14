import "server-only";

// api 서버는 웹 서버에서만 호출한다. 브라우저는 api에 직접 접근하지 않는다.
const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type SessionUser = { userId: string; slackId: string; isAdmin: boolean };
export type Room = { id: string; name: string; capacity: number };
export type Reservation = {
  id: string;
  roomId: string;
  userId: string;
  startsAt: string;
  endsAt: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "NO_SHOW";
  checkedIn: boolean;
};
export type Approval = {
  approvalId: string;
  createdAt: string;
  reservation: { id: string; status: Reservation["status"]; roomName: string; startsAt: string; endsAt: string; requesterSlackId: string };
};

export type PendingItem = { id: string; kind: "create" | "cancel"; summary: string };
export type ChatResult = { reply: string; pending: PendingItem[] };
export type DecisionResult = { status: "executed" | "rejected"; kind: PendingItem["kind"]; summary: string };

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown; token?: string; timeoutMs?: number } = {},
): Promise<T> {
  const { method = "GET", body, token, timeoutMs = 15_000 } = options;
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new ApiError(res.status, data.message ?? `요청에 실패했습니다. (${res.status})`);
  return data as T;
}
