import type { Metadata } from "next";
import { Suspense } from "react";
import { Loading, PageTitle } from "@/lib/ui";
import { LoginForm } from "./login-form";

// 주소에 로그인 토큰이 있으므로 다른 곳으로 주소가 전달되지 않게 한다
export const metadata: Metadata = { title: "로그인 · 회의실", referrer: "no-referrer" };

export default function Page({ searchParams }: PageProps<"/login">) {
  return (
    <div className="mx-auto max-w-md">
      <PageTitle title="로그인" />
      <Suspense fallback={<Loading />}>
        <Login searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Login({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { token } = await searchParams;
  if (typeof token === "string") return <LoginForm token={token} />;

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 text-sm leading-7">
      <p>Slack에서 로그인 링크를 받아 주세요.</p>
      <ol className="mt-2 list-decimal pl-5">
        <li>봇이 있는 채널에서 예약 봇을 멘션하고 <span className="font-semibold">웹</span>이라고 보냅니다.</li>
        <li>봇이 DM으로 보낸 링크를 5분 안에 엽니다.</li>
      </ol>
    </div>
  );
}
