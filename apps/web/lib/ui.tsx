// 여러 페이지에서 쓰는 작은 화면 조각
export const PageTitle = ({ title, note }: { title: string; note?: string }) => (
  <div className="mb-6 border-b-2 border-ink pb-3">
    <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
    {note && <p className="mt-1 text-sm text-muted">{note}</p>}
  </div>
);

export const Loading = () => (
  <p role="status" className="py-16 text-center text-sm text-muted">
    불러오는 중…
  </p>
);

export const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-2xl border border-dashed border-line px-6 py-14 text-center text-sm text-muted">{children}</p>
);
