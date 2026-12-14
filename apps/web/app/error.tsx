"use client";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-6 py-12 text-center">
      <p className="font-bold">화면을 불러오지 못했습니다.</p>
      <p className="mt-1 text-sm text-muted">api 서버가 실행 중인지 확인해 주세요.</p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-4 min-h-11 cursor-pointer rounded-full bg-ink px-5 text-sm font-semibold text-paper"
      >
        다시 시도
      </button>
    </div>
  );
}
