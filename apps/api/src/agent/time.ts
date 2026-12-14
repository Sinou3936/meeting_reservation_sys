const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

// 한국 시간 기준 ISO 8601 문자열 (예: 2026-12-15T14:00:00+09:00)
export function toKstIso(d: Date): string {
  return new Date(d.getTime() + KST_OFFSET_MS).toISOString().replace(/\.\d{3}Z$/, "+09:00");
}

const kstFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

// 사용자에게 보여줄 한국 시간 표기 (예: 2026년 12월 15일 (화) 14:00)
export function formatKst(d: Date): string {
  return kstFormatter.format(d);
}
