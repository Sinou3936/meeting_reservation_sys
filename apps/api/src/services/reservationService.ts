import { prisma, ApprovalStatus, Prisma, ReservationStatus } from "@app/db";
import { z } from "zod";

// 방 시간대를 점유하는 상태. 취소/노쇼는 방을 점유하지 않는다.
const ACTIVE_STATUSES = [ReservationStatus.PENDING, ReservationStatus.CONFIRMED];

export type ServiceErrorCode = "NOT_FOUND" | "FORBIDDEN" | "CONFLICT";

// 서비스 계층의 예상 가능한 실패. 라우터/에이전트가 코드로 구분해 처리한다.
export class ServiceError extends Error {
  constructor(
    public readonly code: ServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

// ---------- 입력 스키마 (에이전트 tool과 REST가 같이 사용) ----------

// 시간대 오프셋(+09:00 등)을 허용하는 ISO 8601 문자열을 Date로 변환
const isoDate = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

// 필드 형식 오류가 있으면 값이 Date로 변환되지 않은 채 남으므로, 그때는 교차 검증을 건너뛴다
const whenFieldsValid = { when: (payload: { issues: unknown[] }) => payload.issues.length === 0 };

export const createReservationSchema = z
  .object({
    roomId: z.string().min(1),
    userId: z.string().min(1),
    startsAt: isoDate,
    endsAt: isoDate,
  })
  .refine((v) => v.startsAt.getTime() < v.endsAt.getTime(), {
    error: "종료 시각은 시작 시각보다 늦어야 합니다",
    path: ["endsAt"],
    ...whenFieldsValid,
  })
  .refine((v) => v.startsAt.getTime() > Date.now(), {
    error: "시작 시각은 현재보다 미래여야 합니다",
    path: ["startsAt"],
    ...whenFieldsValid,
  });

export const cancelReservationSchema = z.object({
  reservationId: z.string().min(1),
  userId: z.string().min(1),
});

export const listReservationsSchema = z.object({
  roomId: z.string().min(1).optional(),
  userId: z.string().min(1).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  status: z.enum(ReservationStatus).optional(),
});

export type CreateReservationInput = z.output<typeof createReservationSchema>;
export type CancelReservationInput = z.output<typeof cancelReservationSchema>;
export type ListReservationsInput = z.output<typeof listReservationsSchema>;

// ---------- 서비스 ----------

// 직렬화 충돌(P2034)은 동시 요청끼리 부딪힌 것이므로 짧게 재시도한다.
// 재시도 후에는 먼저 성공한 예약이 보여서 정상적인 중복(CONFLICT)으로 판정된다.
async function withSerializableRetry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run();
    } catch (e) {
      const isConflict = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034";
      if (!isConflict) throw e;
      if (i >= attempts) {
        throw new ServiceError("CONFLICT", "동시에 같은 시간대 요청이 몰렸습니다. 잠시 후 다시 시도해 주세요.");
      }
    }
  }
}

export function listRooms() {
  return prisma.room.findMany({ orderBy: { name: "asc" } });
}

export function listReservations(input: ListReservationsInput) {
  const { roomId, userId, from, to, status } = input;
  return prisma.reservation.findMany({
    where: {
      roomId,
      userId,
      // 상태를 지정하지 않으면 진행 중인 예약만 조회한다
      status: status ?? { in: ACTIVE_STATUSES },
      // [from, to) 구간과 겹치는 예약
      ...(to && { startsAt: { lt: to } }),
      ...(from && { endsAt: { gt: from } }),
    },
    orderBy: { startsAt: "asc" },
    take: 100,
  });
}

// 생성 직후는 승인 대기(PENDING)이며, 승인 요청 레코드도 함께 만든다.
export function createReservation(input: CreateReservationInput) {
  const { roomId, userId, startsAt, endsAt } = input;

  // 조회 후 삽입 사이에 다른 요청이 끼어들지 못하도록 Serializable로 실행한다.
  return withSerializableRetry(() =>
    prisma.$transaction(
      async (tx) => {
        const room = await tx.room.findUnique({ where: { id: roomId }, select: { id: true } });
        if (!room) throw new ServiceError("NOT_FOUND", "존재하지 않는 회의실입니다.");

        const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
        if (!user) throw new ServiceError("NOT_FOUND", "존재하지 않는 사용자입니다.");

        // 같은 방에서 시간대가 겹치는 진행 중 예약이 있는지 확인
        const overlap = await tx.reservation.findFirst({
          where: {
            roomId,
            status: { in: ACTIVE_STATUSES },
            startsAt: { lt: endsAt },
            endsAt: { gt: startsAt },
          },
          select: { id: true },
        });
        if (overlap) throw new ServiceError("CONFLICT", "해당 시간대에 이미 예약이 있습니다.");

        return tx.reservation.create({
          data: {
            roomId,
            userId,
            startsAt,
            endsAt,
            status: ReservationStatus.PENDING,
            approval: { create: {} },
          },
          include: { approval: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    ),
  );
}

// 본인 예약만 취소할 수 있다. 사용자 확인 단계는 호출하는 쪽(에이전트/Slack)의 책임이다.
export function cancelReservation(input: CancelReservationInput) {
  const { reservationId, userId } = input;

  return prisma.$transaction(async (tx) => {
    const reservation = await tx.reservation.findUnique({
      where: { id: reservationId },
      select: { userId: true, endsAt: true },
    });
    if (!reservation) throw new ServiceError("NOT_FOUND", "존재하지 않는 예약입니다.");
    if (reservation.userId !== userId) throw new ServiceError("FORBIDDEN", "본인의 예약만 취소할 수 있습니다.");
    // 끝난 예약은 사용 기록이므로 바꾸지 않는다 (사용 중인 예약은 취소할 수 있다)
    if (reservation.endsAt.getTime() <= Date.now()) throw new ServiceError("CONFLICT", "이미 끝난 예약은 취소할 수 없습니다.");

    // 진행 중인 상태일 때만 갱신해서 동시 취소/노쇼 처리와 겹쳐도 안전하게 한다
    const { count } = await tx.reservation.updateMany({
      where: { id: reservationId, status: { in: ACTIVE_STATUSES } },
      data: { status: ReservationStatus.CANCELLED },
    });
    if (count === 0) throw new ServiceError("CONFLICT", "이미 취소되었거나 종료된 예약입니다.");

    // 승인 대기 중에 신청자가 취소했다면 관리자가 더 이상 처리할 수 없도록 승인 요청을 닫는다
    await tx.approvalRequest.updateMany({
      where: { reservationId, status: ApprovalStatus.PENDING },
      data: { status: ApprovalStatus.REJECTED, decidedBy: "requester-cancel", decidedAt: new Date() },
    });

    return tx.reservation.findUniqueOrThrow({ where: { id: reservationId } });
  });
}
