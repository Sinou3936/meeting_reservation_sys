import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/session";
import { Loading, PageTitle } from "@/lib/ui";
import { ChatView } from "./chat-view";

export const metadata: Metadata = { title: "채팅 예약 · 회의실" };

export default function Page() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle title="채팅 예약" note="예약과 취소는 확인을 눌러야 처리되고, 새 예약은 관리자 승인 후 확정됩니다." />
      <Suspense fallback={<Loading />}>
        <Chat />
      </Suspense>
    </div>
  );
}

async function Chat() {
  const user = await requireUser();
  // 사용자가 바뀌면 이전 대화가 남지 않도록 key를 사용자 ID로 둔다
  return <ChatView key={user.userId} />;
}
