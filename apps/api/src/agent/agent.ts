import Anthropic from "@anthropic-ai/sdk";
import type { PendingAction } from "./pendingActions";
import { buildTools } from "./tools";
import { formatKst } from "./time";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
// tool 호출이 끝없이 반복되는 것을 막는 상한
const MAX_ITERATIONS = 8;
// 대화 기록은 메모리에 보관한다. 여러 서버로 확장하면 Redis로 교체한다.
const MAX_HISTORY_MESSAGES = 20;
const HISTORY_TTL_MS = 60 * 60 * 1000;

type Message = Anthropic.Beta.BetaMessageParam;
const histories = new Map<string, { messages: Message[]; touchedAt: number }>();

// 첫 요청 때 만들어서, API 키가 없어도 서버 기동은 되게 한다
let client: Anthropic | undefined;
const getClient = () => (client ??= new Anthropic());

function buildSystemPrompt(now: Date): string {
  return [
    "당신은 회의실 예약을 도와주는 어시스턴트입니다.",
    `현재 시각: ${formatKst(now)} (한국 시간, UTC+9)`,
    "",
    "- 시각은 모두 한국 시간으로 이해하고, tool에는 초까지 포함한 ISO 8601 형식(예: 2026-12-15T14:00:00+09:00)으로 전달합니다.",
    "- 회의실 ID는 list_rooms로 확인합니다. 사용자가 방 이름으로 말하면 ID로 바꿔서 호출합니다.",
    "- 회의실, 날짜, 시작/종료 시각 중 하나라도 불분명하면 추측하지 말고 되묻습니다.",
    "- create_reservation과 cancel_reservation은 실제로 예약하거나 취소하지 않고, 사용자 확인을 기다리는 요청만 등록합니다.",
    "  따라서 호출 후에는 예약되었다거나 취소되었다고 말하지 말고, 내용을 요약해서 확인 버튼을 눌러 달라고 안내합니다.",
    "- 본인의 예약만 취소할 수 있습니다.",
    "- 예약 상태는 대화 기록이 아니라 list_reservations 조회 결과를 기준으로 판단합니다.",
    "- 이전 답변 끝에 붙은 [시스템 기록: ...]은 그 턴에 tool이 실제로 실행된 결과이므로 그대로 믿되, 답변에는 이 표시를 쓰지 않습니다.",
    "- 답변은 짧고 친절한 한국어로 합니다.",
  ].join("\n");
}

function getHistory(key: string, now: number): Message[] {
  for (const [k, h] of histories) {
    if (now - h.touchedAt > HISTORY_TTL_MS) histories.delete(k);
  }
  return histories.get(key)?.messages ?? [];
}

export type AgentResult = {
  reply: string;
  // 사용자 확인이 필요한 동작. 클라이언트가 확인/거절 버튼으로 보여준다.
  pending: Array<{ id: string; kind: PendingAction["kind"]; summary: string }>;
};

export async function runAgent(params: { conversationId: string; userId: string; message: string }): Promise<AgentResult> {
  const { conversationId, userId, message } = params;
  const now = Date.now();
  // 다른 사용자의 대화와 섞이지 않도록 사용자 ID를 키에 포함한다
  const key = `${userId}:${conversationId}`;
  const history = getHistory(key, now);

  const proposed: PendingAction[] = [];
  const tools = buildTools({ userId, onPropose: (action) => proposed.push(action) });

  const final = await getClient()
    .beta.messages.toolRunner({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      // 정책상 거절되면 서버가 대체 모델로 다시 시도한다
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: buildSystemPrompt(new Date(now)),
      tools,
      messages: [...history, { role: "user", content: message }],
      max_iterations: MAX_ITERATIONS,
    })
    .runUntilDone();

  let reply = final.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();

  if (final.stop_reason === "refusal") {
    reply = "죄송합니다. 이 요청은 처리할 수 없습니다.";
  } else if (!reply) {
    // 반복 상한에 걸렸거나 텍스트 없이 끝난 경우
    reply = "요청을 처리하지 못했습니다. 조금 더 구체적으로 다시 말씀해 주세요.";
  }

  // 도구 호출 블록은 저장하지 않고 텍스트만 이어간다. 대신 tool이 실제로 실행된 사실을
  // 표시로 남겨, 다음 턴에 모델이 자신의 이전 행동을 의심하지 않게 한다.
  const note = proposed.length
    ? `\n\n[시스템 기록: 확인 대기 요청 등록됨 - ${proposed.map((a) => a.summary).join(" / ")}]`
    : "";
  const turn: Message[] = [
    { role: "user", content: message },
    { role: "assistant", content: reply + note },
  ];
  const messages = [...history, ...turn].slice(-MAX_HISTORY_MESSAGES);
  // 기록의 첫 메시지는 user여야 한다
  if (messages[0]?.role === "assistant") messages.shift();
  histories.set(key, { messages, touchedAt: now });

  return {
    reply,
    pending: proposed.map((a) => ({ id: a.id, kind: a.kind, summary: a.summary })),
  };
}
