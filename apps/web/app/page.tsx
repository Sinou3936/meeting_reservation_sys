import Link from "next/link";
import { Suspense } from "react";
import { api, type Reservation, type Room } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { dayStart, formatDay, formatTime, parseDate, requestTime, shiftDate, todayKst } from "@/lib/time";
import { Loading, PageTitle } from "@/lib/ui";

const HOUR_PX = 64;
const HOUR_MS = 60 * 60 * 1000;

export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<Loading />}>
      <Board searchParams={searchParams} />
    </Suspense>
  );
}

async function Board({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const user = await requireUser();
  const date = parseDate((await searchParams).date);
  const start = dayStart(date);
  const end = dayStart(shiftDate(date, 1));
  const query = new URLSearchParams({ from: start.toISOString(), to: end.toISOString() });
  const [rooms, reservations] = await Promise.all([
    api<Room[]>("/rooms"),
    api<Reservation[]>(`/reservations?${query}`),
  ]);

  const now = requestTime();
  const isToday = date === todayKst();

  // 하루를 시간 단위 좌표로 바꾼다. 기본은 8시~20시이고, 예약이 벗어나면 넓힌다.
  const toHour = (iso: string) => Math.min(Math.max((Date.parse(iso) - start.getTime()) / HOUR_MS, 0), 24);
  const firstHour = Math.floor(Math.min(8, ...reservations.map((r) => toHour(r.startsAt))));
  const lastHour = Math.ceil(Math.max(20, ...reservations.map((r) => toHour(r.endsAt))));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const height = hours.length * HOUR_PX;
  const nowTop = ((now - start.getTime()) / HOUR_MS - firstHour) * HOUR_PX;
  const columns = { gridTemplateColumns: `3rem repeat(${rooms.length}, minmax(0, 1fr))` };

  // 오늘 화면에서만 방 머리글에 현재 상태를 보여준다
  const roomState = (roomId: string) => {
    const current = reservations.find(
      (r) => r.roomId === roomId && Date.parse(r.startsAt) <= now && now < Date.parse(r.endsAt),
    );
    if (!current) return { lamp: "bg-ok", text: "비어 있음" };
    // 좁은 화면에서도 한 줄에 들어가도록 짧게 쓴다
    const until = `~${formatTime(current.endsAt)}`;
    return current.status === "PENDING" ? { lamp: "bg-wait", text: `${until} 대기` } : { lamp: "bg-signal", text: `${until} 사용` };
  };

  const dayLink = "flex min-h-11 items-center rounded-full border border-line px-4 text-sm hover:border-ink";

  return (
    <>
      <PageTitle title={formatDay(start)} note="예약은 채팅 화면이나 Slack 예약 봇에게 말하면 됩니다. 예) 내일 2시부터 1시간 회의실 A" />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={`/?date=${shiftDate(date, -1)}`} className={dayLink}>
          ← 이전
        </Link>
        <Link href="/" className={dayLink}>
          오늘
        </Link>
        <Link href={`/?date=${shiftDate(date, 1)}`} className={dayLink}>
          다음 →
        </Link>
        <form action="/" className="flex items-center gap-2 sm:ml-auto">
          <input
            type="date"
            name="date"
            key={date}
            defaultValue={date}
            aria-label="날짜 선택"
            className="min-h-11 rounded-full border border-line bg-surface px-4 font-mono text-sm"
          />
          <button type="submit" className={`${dayLink} cursor-pointer`}>
            이동
          </button>
        </form>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="grid border-b border-ink" style={columns}>
          <span />
          {rooms.map((room) => {
            const state = isToday ? roomState(room.id) : null;
            return (
              <div key={room.id} className="border-l border-line px-2 py-3">
                <p className="truncate text-sm font-bold sm:text-base">{room.name}</p>
                <p className="text-xs text-muted">{room.capacity}인</p>
                {state && (
                  <p className="mt-1 flex items-center gap-1.5 text-xs">
                    <span aria-hidden className={`size-2 shrink-0 rounded-full ${state.lamp}`} />
                    {state.text}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <div className="relative grid" style={{ ...columns, height }}>
          <div>
            {hours.map((hour) => (
              <p key={hour} className="pr-2 pt-0.5 text-right font-mono text-xs text-muted" style={{ height: HOUR_PX }}>
                {String(hour).padStart(2, "0")}
              </p>
            ))}
          </div>

          {rooms.map((room) => (
            <div key={room.id} className="relative border-l border-line">
              {hours.map((hour) => (
                <div key={hour} className="border-b border-line/60" style={{ height: HOUR_PX }} />
              ))}
              {reservations
                .filter((r) => r.roomId === room.id)
                .map((r, i) => {
                  const mine = r.userId === user.userId;
                  const top = (toHour(r.startsAt) - firstHour) * HOUR_PX;
                  const size = Math.max((toHour(r.endsAt) - toHour(r.startsAt)) * HOUR_PX, 22);
                  const tone =
                    r.status === "PENDING"
                      ? "hatch border-wait bg-surface"
                      : mine
                        ? "border-signal bg-signal text-white"
                        : "border-ink bg-ink text-paper";
                  const owner = mine ? "내 예약" : "예약됨";
                  const note = r.status === "PENDING" ? "승인 대기" : r.checkedIn ? "체크인" : "";
                  // 짧은 예약은 한 줄만 들어간다. 높이에 따라 보여줄 줄 수를 정한다.
                  const short = size < 44;
                  return (
                    <div
                      key={r.id}
                      title={`${formatTime(r.startsAt)}~${formatTime(r.endsAt)} ${owner} ${note}`.trim()}
                      className={`rise absolute inset-x-1 overflow-hidden rounded-md border px-1.5 text-xs leading-5 ${tone}`}
                      style={{ top, height: size, animationDelay: `${i * 40}ms` }}
                    >
                      <p className="truncate font-mono font-semibold">
                        {formatTime(r.startsAt)}
                        <span className="hidden sm:inline">~{formatTime(r.endsAt)}</span>
                        {short && <span className="hidden font-sans font-normal sm:inline"> {owner}</span>}
                      </p>
                      {!short && <p className="truncate">{owner}</p>}
                      {size >= 64 && note && <p className="truncate">{note}</p>}
                    </div>
                  );
                })}
            </div>
          ))}

          {isToday && nowTop >= 0 && nowTop <= height && (
            <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-signal" style={{ top: nowTop }}>
              <span className="absolute -top-2.5 left-0 rounded-r bg-signal px-1 font-mono text-[10px] leading-5 text-white">
                {formatTime(new Date(now))}
              </span>
            </div>
          )}
        </div>
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {[
          ["border-signal bg-signal", "내 예약"],
          ["border-ink bg-ink", "예약됨"],
          ["hatch border-wait", "승인 대기"],
        ].map(([tone, text]) => (
          <li key={text} className="flex items-center gap-1.5">
            <span aria-hidden className={`size-3 rounded-sm border ${tone}`} />
            {text}
          </li>
        ))}
      </ul>
    </>
  );
}
