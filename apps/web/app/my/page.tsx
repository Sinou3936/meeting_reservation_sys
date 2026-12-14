import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionButton } from "@/lib/action-button";
import { cancelMyReservation, checkInMyReservation } from "@/lib/actions";
import { api, type Reservation, type Room } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { formatDay, formatTime, requestTime } from "@/lib/time";
import { Empty, Loading, PageTitle } from "@/lib/ui";

export const metadata: Metadata = { title: "내 예약 · 회의실" };

// 체크인은 시작 10분 전부터 가능하다 (마감 여부는 api가 판단한다)
const EARLY_CHECK_IN_MS = 10 * 60 * 1000;

export default function Page() {
  return (
    <>
      <PageTitle title="내 예약" note="시작 후 10분 안에 체크인하지 않으면 자동으로 반납됩니다." />
      <Suspense fallback={<Loading />}>
        <MyReservations />
      </Suspense>
    </>
  );
}

async function MyReservations() {
  const user = await requireUser();
  const now = requestTime();
  const query = new URLSearchParams({ userId: user.userId, from: new Date(now).toISOString() });
  const [rooms, reservations] = await Promise.all([
    api<Room[]>("/rooms"),
    api<Reservation[]>(`/reservations?${query}`),
  ]);
  const roomName = new Map(rooms.map((r) => [r.id, r.name]));

  if (reservations.length === 0) return <Empty>예정된 예약이 없습니다.</Empty>;

  return (
    <ul className="space-y-3">
      {reservations.map((r) => {
        const pending = r.status === "PENDING";
        const canCheckIn = !pending && !r.checkedIn && now >= Date.parse(r.startsAt) - EARLY_CHECK_IN_MS;
        const badge = pending
          ? { text: "승인 대기", style: "border-wait text-wait" }
          : r.checkedIn
            ? { text: "체크인 완료", style: "border-ok text-ok" }
            : { text: "확정", style: "border-ink" };

        return (
          <li key={r.id} className="rise flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center">
            <div className="flex-1">
              <p className="flex items-center gap-2">
                <span className="font-bold">{roomName.get(r.roomId)}</span>
                <span className={`rounded-full border px-2 text-xs ${badge.style}`}>{badge.text}</span>
              </p>
              <p className="mt-1 text-sm text-muted">{formatDay(r.startsAt)}</p>
              <p className="font-mono text-lg font-semibold">
                {formatTime(r.startsAt)} ~ {formatTime(r.endsAt)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canCheckIn && <ActionButton action={checkInMyReservation} id={r.id} label="체크인" tone="signal" />}
              <ActionButton
                action={cancelMyReservation}
                id={r.id}
                label="취소"
                confirmText="이 예약을 취소할까요?"
                tone="plain"
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
