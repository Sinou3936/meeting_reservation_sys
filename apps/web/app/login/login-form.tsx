"use client";

import { useActionState } from "react";
import { login } from "@/lib/actions";

// 링크 미리보기가 토큰을 써버리지 않도록, 버튼을 눌렀을 때만 로그인한다
export function LoginForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(login, {});
  return (
    <form action={formAction} className="rounded-2xl border border-line bg-surface p-5">
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-12 w-full cursor-pointer rounded-full bg-ink font-semibold text-paper disabled:opacity-50"
      >
        {pending ? "로그인 중…" : "로그인"}
      </button>
      {state.error && (
        <p role="alert" className="mt-3 text-sm text-signal">
          {state.error} Slack에서 링크를 다시 받아 주세요.
        </p>
      )}
    </form>
  );
}
