import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionButton } from "@/lib/action-button";
import { approveReservation, rejectReservation } from "@/lib/actions";
import { api, type Approval } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { formatDay, formatTime, requestTime } from "@/lib/time";
import { Empty, Loading, PageTitle } from "@/lib/ui";

export const metadata: Metadata = { title: "승인 · 회의실" };

export default function Page() {
  return (
    <>
      <PageTitle title="승인 대기" note="승인하면 예약이 확정되고, 거절하면 방이 다시 비워집니다." />
      <Suspense fallback={<Loading />}>
        <Approvals />
      </Suspense>
    </>
  );
}

async function Approvals() {
  const user = await requireUser();
  if (!user.isAdmin) return <Empty>관리자만 볼 수 있는 화면입니다.</Empty>;

  const all = await api<Approval[]>(`/approvals?${new URLSearchParams({ slackId: user.slackId })}`);
  // 이미 취소되었거나 반납된 예약의 요청은 처리할 수 없으므로 목록에서 뺀다
  const approvals = all.filter((a) => a.reservation.status === "PENDING");
  if (approvals.length === 0) return <Empty>대기 중인 승인 요청이 없습니다.</Empty>;
  const now = requestTime();

  return (
    <ul className="space-y-3">
      {approvals.map(({ approvalId, createdAt, reservation: r }) => {
        // 지난 시간대는 api가 승인을 거부하므로 거절만 보여준다
        const expired = Date.parse(r.endsAt) <= now;
        return (
          <li key={approvalId} className="rise flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center">
            <div className="flex-1">
              <p className="font-bold">{r.roomName}</p>
              <p className="mt-1 text-sm text-muted">{formatDay(r.startsAt)}</p>
              <p className="font-mono text-lg font-semibold">
                {formatTime(r.startsAt)} ~ {formatTime(r.endsAt)}
              </p>
              <p className="mt-1 text-xs text-muted">
                신청자 <span className="font-mono">{r.requesterSlackId}</span> · {formatDay(createdAt)} {formatTime(createdAt)} 신청
                {expired && " · 지난 시간대"}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {!expired && (
                <ActionButton action={approveReservation} id={approvalId} label="승인" confirmText="예약을 확정할까요?" />
              )}
              <ActionButton
                action={rejectReservation}
                id={approvalId}
                label="거절"
                confirmText="예약을 거절할까요?"
                tone="plain"
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
