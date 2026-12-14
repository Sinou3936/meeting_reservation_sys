import { prisma, ApprovalStatus, ReservationStatus } from "@app/db";
import { z } from "zod";
import { formatKst } from "../agent/time";
import { ServiceError } from "./reservationService";

// 관리자 Slack 사용자 ID 목록 (쉼표로 구분). 예) ADMIN_SLACK_IDS=U012ABC,U034DEF
function adminSlackIds(): Set<string> {
  return new Set(
    (process.env.ADMIN_SLACK_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

export function isAdmin(slackId: string): boolean {
  return adminSlackIds().has(slackId);
}

function assertAdmin(slackId: string) {
  if (!isAdmin(slackId)) throw new ServiceError("FORBIDDEN", "관리자만 처리할 수 있습니다.");
}

const slackId = z.string().regex(/^[A-Za-z0-9_]{1,50}$/, "올바르지 않은 Slack 사용자 ID입니다");

export const decideApprovalSchema = z.object({
  approvalId: z.string().min(1),
  slackId,
});

export const listApprovalsSchema = z.object({
  slackId,
  status: z.enum(ApprovalStatus).optional(),
});

export type DecideApprovalInput = z.output<typeof decideApprovalSchema>;
export type ListApprovalsInput = z.output<typeof listApprovalsSchema>;

export type ApprovalDecision = {
  approvalId: string;
  status: "APPROVED" | "REJECTED";
  reservationId: string;
  // 사용자에게 보여줄 한 줄 요약 (예: 회의실 A, 2026년 12월 15일 화 14:00 ~ ...)
  summary: string;
  requesterSlackId: string;
};

// 승인 대기 목록 (관리자 전용). 상태를 지정하지 않으면 대기 중인 것만 나온다.
export async function listApprovals({ slackId, status }: ListApprovalsInput) {
  assertAdmin(slackId);
  const approvals = await prisma.approvalRequest.findMany({
    where: { status: status ?? ApprovalStatus.PENDING },
    include: { reservation: { include: { room: true, user: true } } },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  return approvals.map((a) => ({
    approvalId: a.id,
    status: a.status,
    createdAt: a.createdAt,
    decidedBy: a.decidedBy,
    decidedAt: a.decidedAt,
    reservation: {
      id: a.reservation.id,
      status: a.reservation.status,
      roomName: a.reservation.room.name,
      startsAt: a.reservation.startsAt,
      endsAt: a.reservation.endsAt,
      requesterSlackId: a.reservation.user.slackId,
    },
  }));
}

// 승인하면 예약이 확정(CONFIRMED)되고, 거절하면 취소(CANCELLED)되어 방이 풀린다.
export function decideApproval(input: DecideApprovalInput, decision: ApprovalDecision["status"]): Promise<ApprovalDecision> {
  assertAdmin(input.slackId);

  return prisma.$transaction(async (tx) => {
    const approval = await tx.approvalRequest.findUnique({
      where: { id: input.approvalId },
      include: { reservation: { include: { room: true, user: true } } },
    });
    if (!approval) throw new ServiceError("NOT_FOUND", "존재하지 않는 승인 요청입니다.");

    const { reservation } = approval;
    if (approval.status !== ApprovalStatus.PENDING) {
      throw new ServiceError("CONFLICT", "이미 처리된 승인 요청입니다.");
    }
    if (reservation.status !== ReservationStatus.PENDING) {
      throw new ServiceError("CONFLICT", "이미 취소되었거나 종료된 예약입니다.");
    }
    if (decision === "APPROVED" && reservation.endsAt.getTime() <= Date.now()) {
      throw new ServiceError("CONFLICT", "이미 지난 시간대의 예약은 승인할 수 없습니다.");
    }

    // 동시에 처리되는 경우를 막기 위해 대기 상태일 때만 갱신한다
    const approvalUpdate = await tx.approvalRequest.updateMany({
      where: { id: approval.id, status: ApprovalStatus.PENDING },
      data: { status: decision, decidedBy: input.slackId, decidedAt: new Date() },
    });
    const reservationUpdate = await tx.reservation.updateMany({
      where: { id: reservation.id, status: ReservationStatus.PENDING },
      data: { status: decision === "APPROVED" ? ReservationStatus.CONFIRMED : ReservationStatus.CANCELLED },
    });
    // 하나라도 갱신되지 않았다면 그 사이에 상태가 바뀐 것이므로 전체를 되돌린다
    if (approvalUpdate.count === 0 || reservationUpdate.count === 0) {
      throw new ServiceError("CONFLICT", "처리하는 사이에 상태가 바뀌었습니다. 다시 확인해 주세요.");
    }

    return {
      approvalId: approval.id,
      status: decision,
      reservationId: reservation.id,
      summary: `${reservation.room.name}, ${formatKst(reservation.startsAt)} ~ ${formatKst(reservation.endsAt)}`,
      requesterSlackId: reservation.user.slackId,
    };
  });
}
