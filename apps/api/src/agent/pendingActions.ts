import { randomUUID } from "node:crypto";
import {
  ServiceError,
  cancelReservation,
  createReservation,
  type CancelReservationInput,
  type CreateReservationInput,
} from "../services/reservationService";

// 모델이 제안한 되돌리기 어려운 동작은 여기에 보관하고, 사용자가 직접 확인해야 실행한다.
const TTL_MS = 10 * 60 * 1000;

type Common = { id: string; userId: string; summary: string; expiresAt: number };
export type PendingAction =
  | (Common & { kind: "create"; input: CreateReservationInput })
  | (Common & { kind: "cancel"; input: CancelReservationInput });

type NewAction =
  | { kind: "create"; userId: string; summary: string; input: CreateReservationInput }
  | { kind: "cancel"; userId: string; summary: string; input: CancelReservationInput };

// 서버 메모리 저장소. 여러 서버로 확장하면 Redis로 교체한다.
const store = new Map<string, PendingAction>();

function purgeExpired(now: number) {
  for (const [id, action] of store) {
    if (action.expiresAt <= now) store.delete(id);
  }
}

export function addPending(action: NewAction): PendingAction {
  const now = Date.now();
  purgeExpired(now);
  const pending = { ...action, id: randomUUID(), expiresAt: now + TTL_MS } as PendingAction;
  store.set(pending.id, pending);
  return pending;
}

// 한 번만 꺼낼 수 있다. 본인 요청만 꺼낼 수 있고, 만료됐으면 없는 것으로 취급한다.
export function takePending(id: string, userId: string): PendingAction {
  const action = store.get(id);
  if (!action || action.expiresAt <= Date.now()) {
    store.delete(id);
    throw new ServiceError("NOT_FOUND", "확인 요청이 만료되었거나 존재하지 않습니다.");
  }
  if (action.userId !== userId) throw new ServiceError("FORBIDDEN", "본인의 확인 요청만 처리할 수 있습니다.");
  store.delete(id);
  return action;
}

export async function executePending(action: PendingAction) {
  switch (action.kind) {
    case "create":
      return createReservation(action.input);
    case "cancel":
      return cancelReservation(action.input);
  }
}
