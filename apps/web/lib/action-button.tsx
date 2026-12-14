"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "./actions";

const tones = {
  primary: "bg-ink text-paper hover:opacity-85",
  signal: "bg-signal text-white hover:opacity-85",
  plain: "border border-line hover:border-ink",
} as const;

const base = "min-h-11 rounded-full px-5 text-sm font-semibold transition disabled:opacity-50 cursor-pointer";

// confirmText가 있으면 한 번 더 확인한 뒤에 실행한다 (예약 확정, 취소처럼 되돌릴 수 없는 동작)
export function ActionButton({
  action,
  id,
  label,
  confirmText,
  tone = "primary",
}: {
  action: (state: ActionState, form: FormData) => Promise<ActionState>;
  id: string;
  label: string;
  confirmText?: string;
  tone?: keyof typeof tones;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [asking, setAsking] = useState(false);

  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {confirmText && !asking ? (
        <button type="button" onClick={() => setAsking(true)} className={`${base} ${tones[tone]}`}>
          {label}
        </button>
      ) : (
        <>
          {confirmText && <span className="text-sm">{confirmText}</span>}
          <button type="submit" disabled={pending} className={`${base} ${tones[tone]}`}>
            {pending ? "처리 중…" : confirmText ? `${label} 확정` : label}
          </button>
          {confirmText && (
            <button type="button" onClick={() => setAsking(false)} className={`${base} ${tones.plain}`}>
              아니오
            </button>
          )}
        </>
      )}
      {state.error && (
        <p role="alert" className="w-full text-sm text-signal">
          {state.error}
        </p>
      )}
    </form>
  );
}
