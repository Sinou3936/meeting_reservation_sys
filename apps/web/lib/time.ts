// 화면의 날짜와 시각은 서버 위치와 관계없이 한국 시간으로 표시한다
const TIME_ZONE = "Asia/Seoul";
const DAY_MS = 24 * 60 * 60 * 1000;

const timeFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const dayFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: TIME_ZONE, month: "long", day: "numeric", weekday: "short" });

export const formatTime = (value: string | Date) => timeFormat.format(new Date(value));
export const formatDay = (value: string | Date) => dayFormat.format(new Date(value));

const toKstDate = (ms: number) => new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

// 서버 컴포넌트는 요청마다 한 번만 실행되므로, 렌더링 중에 현재 시각을 읽어도 된다
export const requestTime = () => Date.now();

export const todayKst = () => toKstDate(Date.now());
export const dayStart = (date: string) => new Date(`${date}T00:00:00+09:00`);
export const shiftDate = (date: string, days: number) => toKstDate(dayStart(date).getTime() + days * DAY_MS);

// 주소창에 잘못된 날짜가 들어오면 오늘로 처리한다
export function parseDate(value: string | string[] | undefined): string {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const ms = dayStart(value).getTime();
    if (!Number.isNaN(ms) && toKstDate(ms) === value) return value;
  }
  return todayKst();
}
