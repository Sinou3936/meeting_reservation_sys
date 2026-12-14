import { prisma, ReservationStatus } from "@app/db";
import { z } from "zod";
import { formatKst } from "../agent/time";
import { ServiceError } from "./reservationService";

// 체크인은 시작 10분 전부터 가능하다
const EARLY_CHECK_IN_MS = 10 * 60 * 1000;

// 시작 후 이 시간 안에 체크인이 없으면 노쇼로 반납한다 (기본 10분)
export function graceMs(): number {
  const minutes = Number(process.env.NOSHOW_GRACE_MINUTES ?? 10);
  return (Number.isFinite(minutes) && minutes > 0 ? minutes : 10) * 60 * 1000;
}

// 체크인 마감 시각. 시작 시각이 지난 뒤에 승인된 예약은 승인 시각을 기준으로 여유를 준다.
export function checkInDeadline(startsAt: Date, approvedAt: Date | null | undefined): Date {
  const base = Math.max(startsAt.getTime(), approvedAt?.getTime() ?? 0);
  return new Date(base + graceMs());
}

export const checkInSchema = z.object({
  reservationId: z.string().min(1),
  userId: z.string().min(1),
});

export type CheckInInput = z.output<typeof checkInSchema>;

export type ReservationInfo = {
  reservationId: string;
  // 사용자에게 보여줄 한 줄 요약
  summary: string;
  requesterSlackId: string;
};

const withDetails = { room: true, user: true, approval: true } as const;

const toInfo = (r: {
  id: string;
  startsAt: Date;
  endsAt: Date;
  room: { name: string };
  user: { slackId: string };
}): ReservationInfo => ({
  reservationId: r.id,
  summary: `${r.room.name}, ${formatKst(r.startsAt)} ~ ${formatKst(r.endsAt)}`,
  requesterSlackId: r.user.slackId,
});

// 본인의 확정된 예약만 체크인할 수 있다. 이미 체크인한 경우에는 그대로 성공으로 처리한다.
export async function checkIn({ reservationId, userId }: CheckInInput): Promise<ReservationInfo> {
  const reservation = await prisma.reservation.findUnique({ where: { id: reservationId }, include: withDetails });
  if (!reservation) throw new ServiceError("NOT_FOUND", "존재하지 않는 예약입니다.");
  if (reservation.userId !== userId) throw new ServiceError("FORBIDDEN", "본인의 예약만 체크인할 수 있습니다.");
  if (reservation.status === ReservationStatus.NO_SHOW) {
    throw new ServiceError("CONFLICT", "체크인 시간이 지나 이미 반납된 예약입니다.");
  }
  if (reservation.status !== ReservationStatus.CONFIRMED) {
    throw new ServiceError("CONFLICT", "확정된 예약만 체크인할 수 있습니다.");
  }
  if (reservation.checkedIn) return toInfo(reservation);

  const now = Date.now();
  if (now < reservation.startsAt.getTime() - EARLY_CHECK_IN_MS) {
    throw new ServiceError("CONFLICT", "체크인은 시작 10분 전부터 할 수 있습니다.");
  }
  if (now > checkInDeadline(reservation.startsAt, reservation.approval?.decidedAt).getTime()) {
    throw new ServiceError("CONFLICT", "체크인 시간이 지났습니다.");
  }

  // 노쇼 처리와 동시에 실행되어도 한쪽만 성공하도록 조건부로 갱신한다
  const { count } = await prisma.reservation.updateMany({
    where: { id: reservationId, status: ReservationStatus.CONFIRMED, checkedIn: false },
    data: { checkedIn: true },
  });
  if (count === 0) throw new ServiceError("CONFLICT", "처리하는 사이에 예약 상태가 바뀌었습니다.");
  return toInfo(reservation);
}

// 마감이 지났고 체크인이 없으면 NO_SHOW로 바꾸고 기록을 남긴다. 해당되지 않으면 null.
export function releaseIfNoShow(reservationId: string): Promise<ReservationInfo | null> {
  return prisma.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({ where: { id: reservationId }, include: withDetails });
    if (!reservation || reservation.status !== ReservationStatus.CONFIRMED || reservation.checkedIn) return null;

    // 타이머가 아주 조금 일찍 실행되는 경우를 위해 1초 여유를 둔다
    const deadline = checkInDeadline(reservation.startsAt, reservation.approval?.decidedAt);
    if (Date.now() < deadline.getTime() - 1000) return null;

    const { count } = await tx.reservation.updateMany({
      where: { id: reservationId, status: ReservationStatus.CONFIRMED, checkedIn: false },
      data: { status: ReservationStatus.NO_SHOW },
    });
    if (count === 0) return null;

    await tx.noShowLog.create({ data: { reservationId } });
    return toInfo(reservation);
  });
}
