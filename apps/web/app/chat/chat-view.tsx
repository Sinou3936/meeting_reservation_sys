"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { decidePending, sendChatMessage } from "@/lib/actions";
import type { PendingItem } from "@/lib/api";

type Pending = PendingItem & {
  // 처리 결과 문구. final이면 버튼을 더 보여주지 않는다.
  note?: string;
  final?: boolean;
  failed?: boolean;
};
type Message = { role: "user" | "bot"; text: string; pending?: Pending[] };

const EXAMPLES = ["내일 오후 2시부터 1시간 회의실 A 예약해줘", "내일 비어 있는 회의실 알려줘", "내 예약 보여줘"];
const KIND_LABEL = { create: "예약 요청", cancel: "예약 취소" } as const;
const button = "min-h-11 cursor-pointer rounded-full px-5 text-sm font-semibold transition disabled:opacity-50";

export function ChatView() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, startTransition] = useTransition();
  // 같은 대화는 같은 ID로 보내야 에이전트가 앞 내용을 기억한다
  const conversationId = useRef("");
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (messages.length > 0) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [messages, busy]);

  const append = (message: Message) => setMessages((list) => [...list, message]);

  const send = (text: string) => {
    const message = text.trim();
    if (!message || busy) return;
    conversationId.current ||= `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    setInput("");
    append({ role: "user", text: message });
    startTransition(async () => {
      const result = await sendChatMessage(conversationId.current, message);
      append(
        "error" in result
          ? { role: "bot", text: result.error }
          : { role: "bot", text: result.reply, pending: result.pending },
      );
    });
  };

  const updatePending = (id: string, change: Partial<Pending>) =>
    setMessages((list) =>
      list.map((m) => ({ ...m, pending: m.pending?.map((p) => (p.id === id ? { ...p, ...change } : p)) })),
    );

  const decide = (item: Pending, decision: "confirm" | "reject") => {
    startTransition(async () => {
      const result = await decidePending(item.id, decision);
      if ("error" in result) {
        updatePending(item.id, { note: result.error, final: result.final, failed: true });
        return;
      }
      const note =
        result.status === "rejected"
          ? "요청을 거절했습니다."
          : result.kind === "create"
            ? "예약을 신청했습니다. 관리자 승인 후 확정됩니다."
            : "예약을 취소했습니다.";
      updatePending(item.id, { note, final: true, failed: false });
    });
  };

  const reset = () => {
    conversationId.current = "";
    setMessages([]);
  };

  return (
    <div className="flex flex-col gap-3">
      {messages.length === 0 ? (
        <ul className="flex flex-col items-start gap-2">
          {EXAMPLES.map((example) => (
            <li key={example}>
              <button type="button" onClick={() => send(example)} className={`${button} rise border border-line bg-surface font-normal hover:border-ink`}>
                {example}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div role="log" aria-live="polite" className="flex flex-col gap-3">
          {messages.map((m, i) => (
            <div key={i} className={`rise flex max-w-[85%] flex-col gap-2 ${m.role === "user" ? "self-end" : "self-start"}`}>
              <p
                className={`whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-6 ${
                  m.role === "user" ? "bg-ink text-paper" : "border border-line bg-surface"
                }`}
              >
                {m.text}
              </p>
              {m.pending?.map((item) => (
                <div key={item.id} className="rounded-2xl border-2 border-signal bg-surface p-4">
                  <p className="text-xs font-bold text-signal">{KIND_LABEL[item.kind]}</p>
                  <p className="mt-1 text-sm font-semibold">{item.summary}</p>
                  {!item.final && (
                    <div className="mt-3 flex gap-2">
                      <button type="button" disabled={busy} onClick={() => decide(item, "confirm")} className={`${button} bg-ink text-paper`}>
                        확인
                      </button>
                      <button type="button" disabled={busy} onClick={() => decide(item, "reject")} className={`${button} border border-line hover:border-ink`}>
                        거절
                      </button>
                    </div>
                  )}
                  {item.note && (
                    <p role="status" className={`mt-2 text-sm ${item.failed ? "text-signal" : "text-ok"}`}>
                      {item.note}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {busy && (
        <p role="status" className="self-start text-sm text-muted">
          처리 중…
        </p>
      )}
      {/* 아래에 고정된 입력창에 마지막 메시지가 가려지지 않도록 그 높이만큼 여유를 두고 스크롤한다 */}
      <div ref={bottom} className="scroll-mb-24" />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="sticky bottom-0 flex items-end gap-2 bg-paper py-3"
      >
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // 한글 조합 중의 Enter는 보내지 않는다. Shift+Enter는 줄바꿈이다.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(input);
            }
          }}
          rows={1}
          maxLength={2000}
          aria-label="메시지"
          placeholder="예) 내일 3시에 회의실 B 1시간"
          className="min-h-12 flex-1 resize-none rounded-3xl border border-line bg-surface px-4 py-3 text-base outline-none focus:border-ink"
        />
        <button type="submit" disabled={busy || !input.trim()} className={`${button} min-h-12 bg-signal text-white`}>
          보내기
        </button>
      </form>
      {messages.length > 0 && (
        <button type="button" disabled={busy} onClick={reset} className="cursor-pointer self-center text-sm text-muted underline">
          새 대화
        </button>
      )}
    </div>
  );
}
