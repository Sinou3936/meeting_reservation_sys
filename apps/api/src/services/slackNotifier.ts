import { prisma } from "@app/db";
import { WebClient } from "@slack/web-api";
import { formatKst } from "../agent/time";
import type { ApprovalDecision } from "./approvalService";
import { graceMs, type ReservationInfo } from "./checkInService";

// 메시지 버튼의 action_id. apps/slack의 핸들러와 같은 값이어야 한다.
const ACTION_APPROVE = "approval_approve";
const ACTION_REJECT = "approval_reject";
const ACTION_CHECK_IN = "check_in";

// 첫 사용 때 만든다. 토큰이 없어도 서버 기동은 되게 한다.
let client: WebClient | undefined;
function getClient(): WebClient | undefined {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) return undefined;
  return (client ??= new WebClient(token));
}

// Slack mrkdwn에서 특수 의미가 있는 문자를 이스케이프한다
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// 새 예약이 신청되면 승인 채널에 승인/거절 버튼이 달린 메시지를 올린다.
// 알림 실패가 예약 신청 자체를 실패시키면 안 되므로 예외를 던지지 않고 로그만 남긴다.
export async function notifyApprovalRequested(reservationId: string): Promise<void> {
  try {
    const slack = getClient();
    const channel = process.env.APPROVAL_CHANNEL_ID;
    if (!slack || !channel) {
      console.warn("승인 알림을 건너뜁니다. SLACK_BOT_TOKEN과 APPROVAL_CHANNEL_ID를 확인하세요.");
      return;
    }

    const approval = await prisma.approvalRequest.findUnique({
      where: { reservationId },
      include: { reservation: { include: { room: true, user: true } } },
    });
    if (!approval) return;

    const { reservation } = approval;
    const when = `${formatKst(reservation.startsAt)} ~ ${formatKst(reservation.endsAt)}`;
    const text = `새 예약 승인 요청: ${reservation.room.name}, ${when}`;

    await slack.chat.postMessage({
      channel,
      text,
      blocks: [
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: `*새 예약 승인 요청*\n회의실: ${escape(reservation.room.name)}\n일시: ${escape(when)}\n신청자: <@${reservation.user.slackId}>`,
          },
        },
        {
          type: "actions",
          block_id: `approval_${approval.id}`,
          elements: [
            { type: "button", text: { type: "plain_text", text: "승인" }, style: "primary", action_id: ACTION_APPROVE, value: approval.id },
            { type: "button", text: { type: "plain_text", text: "거절" }, style: "danger", action_id: ACTION_REJECT, value: approval.id },
          ],
        },
      ],
    });
  } catch (e) {
    console.error("승인 요청 알림 전송 실패", e);
  }
}

// 시작 시각에 신청자에게 체크인 버튼이 달린 DM을 보낸다.
// 작업 큐에서 재시도할 수 있도록 전송 실패는 예외를 그대로 던진다.
export async function sendCheckInReminder(reservationId: string): Promise<void> {
  const slack = getClient();
  if (!slack) return;

  const reservation = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { room: true, user: true },
  });
  if (!reservation || reservation.status !== "CONFIRMED" || reservation.checkedIn) return;

  const summary = `${reservation.room.name}, ${formatKst(reservation.startsAt)} ~ ${formatKst(reservation.endsAt)}`;
  const minutes = Math.round(graceMs() / 60_000);
  const text = `예약 시간이 되었습니다. ${minutes}분 안에 체크인하지 않으면 예약이 자동 반납됩니다.\n${summary}`;

  await slack.chat.postMessage({
    channel: reservation.user.slackId,
    text,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: escape(text) } },
      {
        type: "actions",
        block_id: `checkin_${reservation.id}`,
        elements: [
          { type: "button", text: { type: "plain_text", text: "체크인" }, style: "primary", action_id: ACTION_CHECK_IN, value: reservation.id },
        ],
      },
    ],
  });
}

// 노쇼로 반납된 사실을 신청자에게 알린다. 실패해도 반납 처리에는 영향을 주지 않는다.
export async function notifyNoShowReleased(info: ReservationInfo): Promise<void> {
  try {
    const slack = getClient();
    if (!slack) return;
    await slack.chat.postMessage({
      channel: info.requesterSlackId,
      text: `⏰ 체크인이 없어 예약이 자동 반납되었습니다.\n${info.summary}`,
    });
  } catch (e) {
    console.error("노쇼 반납 알림 전송 실패", e);
  }
}

// 처리 결과를 신청자에게 DM으로 알린다. 실패해도 승인 처리 결과에는 영향을 주지 않는다.
export async function notifyRequesterOfDecision(decision: ApprovalDecision): Promise<void> {
  try {
    const slack = getClient();
    if (!slack) return;
    const text =
      decision.status === "APPROVED"
        ? `✅ 예약이 승인되었습니다.\n${decision.summary}`
        : `❌ 예약이 거절되었습니다.\n${decision.summary}`;
    await slack.chat.postMessage({ channel: decision.requesterSlackId, text });
  } catch (e) {
    console.error("신청자 결과 알림 전송 실패", e);
  }
}
