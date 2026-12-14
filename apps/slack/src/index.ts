import { App, type AllMiddlewareArgs, type BlockAction, type ButtonAction, type types } from "@slack/bolt";
import {
  ApiError,
  approveRequest,
  chat,
  checkIn,
  confirmAction,
  createLoginLink,
  ensureUser,
  rejectAction,
  rejectApproval,
  type PendingItem,
} from "./apiClient";

const botToken = process.env.SLACK_BOT_TOKEN;
const appToken = process.env.SLACK_APP_TOKEN;
if (!botToken || !appToken) {
  throw new Error("SLACK_BOT_TOKEN과 SLACK_APP_TOKEN이 필요합니다. .env를 확인하세요.");
}

// 로컬 개발이 편하도록 Socket Mode로 연결한다 (공개 URL 불필요)
const app = new App({ token: botToken, appToken, socketMode: true });

const ACTION_CONFIRM = "agent_confirm";
const ACTION_REJECT = "agent_reject";

// Slack mrkdwn에서 특수 의미가 있는 문자를 이스케이프한다
const escapeMrkdwn = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const KIND_LABEL = { create: "예약 요청", cancel: "예약 취소" } as const;

// "@봇 웹"처럼 이 단어만 보낸 경우에 웹 로그인 링크를 준다
const WEB_LOGIN_COMMAND = /^(웹|web|로그인)$/i;

// 에이전트 답변과, 사용자 확인이 필요한 동작마다 확인/거절 버튼을 붙인 메시지를 만든다
function buildReplyBlocks(reply: string, pending: PendingItem[]): types.KnownBlock[] {
  const blocks: types.KnownBlock[] = [{ type: "section", text: { type: "mrkdwn", text: escapeMrkdwn(reply) } }];
  for (const item of pending) {
    blocks.push(
      {
        type: "section",
        text: { type: "mrkdwn", text: `*${KIND_LABEL[item.kind]}*\n${escapeMrkdwn(item.summary)}` },
      },
      {
        type: "actions",
        block_id: `pending_${item.id}`,
        elements: [
          { type: "button", text: { type: "plain_text", text: "확인" }, style: "primary", action_id: ACTION_CONFIRM, value: item.id },
          { type: "button", text: { type: "plain_text", text: "거절" }, action_id: ACTION_REJECT, value: item.id },
        ],
      },
    );
  }
  return blocks;
}

type Client = AllMiddlewareArgs["client"];
type Logger = AllMiddlewareArgs["logger"];

// 봇이 답변한 스레드. 이 스레드에서는 멘션 없이도 이어서 대화한다.
const activeThreads = new Set<string>();
// 봇이 참여하지 않은 스레드는 매 메시지마다 조회하지 않도록 잠시 기억한다
const NOT_PARTICIPATING_TTL_MS = 5 * 60 * 1000;
const notParticipating = new Map<string, number>();

const threadKey = (channel: string, threadTs: string) => `${channel}:${threadTs}`;

// 스레드에 봇의 메시지가 있는지 확인한다. 서버를 재시작해도 이어지도록 Slack에서 직접 조회한다.
async function botParticipates(client: Client, logger: Logger, channel: string, threadTs: string, botUserId: string) {
  const key = threadKey(channel, threadTs);
  if (activeThreads.has(key)) return true;
  const checkedAt = notParticipating.get(key);
  if (checkedAt && Date.now() - checkedAt < NOT_PARTICIPATING_TTL_MS) return false;

  try {
    const res = await client.conversations.replies({ channel, ts: threadTs, limit: 200 });
    if (res.messages?.some((m) => m.user === botUserId)) {
      activeThreads.add(key);
      return true;
    }
  } catch (e) {
    // 매니페스트의 history 스코프가 없거나 재설치를 안 한 경우 등. 멘션 방식은 계속 동작한다.
    logger.warn("스레드 참여 여부 조회 실패. history 스코프와 재설치 여부를 확인하세요.", e);
  }
  notParticipating.set(key, Date.now());
  return false;
}

// 사용자 메시지 한 건을 에이전트에 전달하고 결과를 스레드에 답한다 (멘션/스레드 답장 공통)
async function processMessage(params: {
  client: Client;
  logger: Logger;
  channel: string;
  threadTs: string;
  slackUserId: string;
  text: string;
}) {
  const { client, logger, channel, threadTs, slackUserId, text } = params;
  const reply = (replyText: string, blocks?: types.KnownBlock[]) =>
    client.chat.postMessage({ channel, thread_ts: threadTs, text: replyText, blocks });

  try {
    // 웹 로그인 링크 요청은 에이전트에 보내지 않는다
    if (WEB_LOGIN_COMMAND.test(text)) {
      const link = await createLoginLink(slackUserId);
      // 링크를 가진 사람은 누구나 로그인할 수 있으므로 채널이 아닌 본인 DM으로만 보낸다
      await client.chat.postMessage({
        channel: slackUserId,
        text: `<${link.url}|회의실 예약 웹 열기>\n${link.expiresInMinutes}분 안에 한 번만 사용할 수 있습니다. 다른 사람에게 전달하지 마세요.`,
        unfurl_links: false,
        unfurl_media: false,
      });
      await reply("웹 로그인 링크를 DM으로 보냈습니다.");
      activeThreads.add(threadKey(channel, threadTs));
      return;
    }

    const user = await ensureUser(slackUserId);
    // 같은 스레드는 같은 대화로 이어진다
    const result = await chat({ conversationId: threadKey(channel, threadTs), userId: user.id, message: text });
    await reply(result.reply, buildReplyBlocks(result.reply, result.pending));
    activeThreads.add(threadKey(channel, threadTs));
    logger.info(`답변 전송 완료 확인대기=${result.pending.length}건`);
  } catch (e) {
    logger.error("메시지 처리 실패", e);
    await reply("죄송합니다. 요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}

app.event("app_mention", async ({ event, client, logger }) => {
  const threadTs = event.thread_ts ?? event.ts;
  const text = event.text.replace(/<@[A-Z0-9]+>/g, "").trim();
  logger.info(`멘션 수신 user=${event.user} channel=${event.channel} thread=${threadTs} 길이=${text.length}`);
  if (!event.user) return;

  if (!text) {
    await client.chat.postMessage({
      channel: event.channel,
      thread_ts: threadTs,
      text: "무엇을 도와드릴까요? 예) 내일 오후 2시부터 3시까지 회의실 A 예약해줘\n웹에서 보려면 '웹'이라고 보내 주세요.",
    });
    return;
  }
  await processMessage({ client, logger, channel: event.channel, threadTs, slackUserId: event.user, text });
});

// 봇이 참여한 스레드에서는 멘션 없이 단 답장도 처리한다
app.message(async ({ message, client, context, logger }) => {
  // 사용자가 직접 쓴 일반 메시지만 대상으로 한다 (봇 메시지, 수정/삭제 등은 제외)
  if (message.subtype !== undefined) return;
  const { thread_ts: threadTs, ts, user, text, channel } = message;
  if (!threadTs || threadTs === ts || !user || message.bot_id || !text?.trim()) return;

  const botUserId = context.botUserId;
  if (!botUserId) return;
  // 멘션이 있는 메시지는 app_mention 핸들러가 처리하므로 중복 처리하지 않는다
  if (text.includes(`<@${botUserId}`)) return;

  if (!(await botParticipates(client, logger, channel, threadTs, botUserId))) return;

  logger.info(`스레드 답장 수신 user=${user} channel=${channel} thread=${threadTs} 길이=${text.trim().length}`);
  await processMessage({ client, logger, channel, threadTs, slackUserId: user, text: text.trim() });
});

// 확인/거절 버튼 처리. 누른 사람이 요청자 본인인지는 api가 검증한다.
function registerDecision(actionId: string, decide: typeof confirmAction, doneText: (kind: "create" | "cancel") => string) {
  app.action<BlockAction<ButtonAction>>(actionId, async ({ ack, body, action, respond, logger }) => {
    await ack();
    const pendingId = action.value;
    if (!pendingId) return;

    const ephemeral = (text: string) => respond({ response_type: "ephemeral", replace_original: false, text });

    try {
      const user = await ensureUser(body.user.id);
      const result = await decide(pendingId, user.id);
      const text = `${doneText(result.kind)}\n${escapeMrkdwn(result.summary)}`;
      await respond({ replace_original: true, text, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] });
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        await ephemeral("요청한 본인만 확인하거나 거절할 수 있습니다.");
      } else if (e instanceof ApiError && e.status === 404) {
        await ephemeral("이 요청은 만료되었거나 이미 처리되었습니다.");
      } else if (e instanceof ApiError && e.status === 409) {
        // 확인하는 사이에 상황이 바뀐 경우(예: 같은 시간대에 다른 예약이 생김). 버튼을 없애고 사유를 알린다.
        const text = `처리하지 못했습니다. ${escapeMrkdwn(e.message)}`;
        await respond({ replace_original: true, text, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] });
      } else {
        logger.error("버튼 처리 실패", e);
        await ephemeral("처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      }
    }
  });
}

registerDecision(ACTION_CONFIRM, confirmAction, (kind) =>
  kind === "create" ? "✅ 예약이 신청되었습니다. 관리자 승인을 기다리는 중입니다." : "✅ 예약이 취소되었습니다.",
);
registerDecision(ACTION_REJECT, rejectAction, () => "요청을 거절했습니다. 변경된 내용은 없습니다.");

// 관리자의 승인/거절 버튼 처리. 관리자 여부는 api가 검증한다. (action_id는 api의 slackNotifier와 같아야 한다)
function registerApproval(actionId: string, decide: typeof approveRequest, doneText: string) {
  app.action<BlockAction<ButtonAction>>(actionId, async ({ ack, body, action, respond, logger }) => {
    await ack();
    const approvalId = action.value;
    if (!approvalId) return;

    const ephemeral = (text: string) => respond({ response_type: "ephemeral", replace_original: false, text });
    const replace = (text: string) =>
      respond({ replace_original: true, text, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] });

    try {
      const result = await decide(approvalId, body.user.id);
      await replace(
        `${doneText}\n${escapeMrkdwn(result.summary)}\n신청자: <@${result.requesterSlackId}> / 처리자: <@${body.user.id}>`,
      );
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        await ephemeral("관리자만 승인하거나 거절할 수 있습니다.");
      } else if (e instanceof ApiError && e.status === 404) {
        await ephemeral("존재하지 않는 승인 요청입니다.");
      } else if (e instanceof ApiError && e.status === 409) {
        // 이미 처리되었거나 신청자가 취소한 경우. 버튼을 없애고 사유를 알린다.
        await replace(`처리하지 못했습니다. ${escapeMrkdwn(e.message)}`);
      } else {
        logger.error("승인 버튼 처리 실패", e);
        await ephemeral("처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.");
      }
    }
  });
}

registerApproval("approval_approve", approveRequest, "✅ 예약을 승인했습니다.");
registerApproval("approval_reject", rejectApproval, "❌ 예약을 거절했습니다.");

// 체크인 버튼 처리 (action_id는 api의 slackNotifier와 같아야 한다)
app.action<BlockAction<ButtonAction>>("check_in", async ({ ack, body, action, respond, logger }) => {
  await ack();
  const reservationId = action.value;
  if (!reservationId) return;

  const replace = (text: string) =>
    respond({ replace_original: true, text, blocks: [{ type: "section", text: { type: "mrkdwn", text } }] });

  try {
    const user = await ensureUser(body.user.id);
    const result = await checkIn(reservationId, user.id);
    await replace(`✅ 체크인되었습니다.\n${escapeMrkdwn(result.summary)}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      // 마감이 지났거나 취소된 경우. 버튼을 없애고 사유를 알린다.
      await replace(`체크인할 수 없습니다. ${escapeMrkdwn(e.message)}`);
    } else {
      logger.error("체크인 처리 실패", e);
      await respond({
        response_type: "ephemeral",
        replace_original: false,
        text: "체크인에 실패했습니다. 잠시 후 다시 시도해 주세요.",
      });
    }
  }
});

(async () => {
  await app.start();
  console.log("slack 봇 실행 중 (Socket Mode)");
})();
