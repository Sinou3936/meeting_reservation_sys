// 평가 전용 DB를 쓰도록 반드시 첫 번째로 불러온다
import "./db";
import { execSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@app/db";
import { runAgent } from "../apps/api/src/agent/agent";
import { createReservation } from "../apps/api/src/services/reservationService";

// 사용법: npm run eval -- [--limit N] [--id 접두사] [--concurrency N]
// 실제 Claude API를 호출하므로 비용이 든다. 처음에는 --limit 으로 적게 돌려본다.

type Expect = {
  kind: "create" | "cancel" | "none";
  has?: string[]; // 확인 요청 요약에 모두 포함되어야 하는 문자열
  any?: string[]; // 답변에 하나라도 포함되어야 하는 문자열
  all?: string[]; // 답변에 모두 포함되어야 하는 문자열
};
type Case = { id: string; message: string; expect: Expect };

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const KST = 9 * HOUR;

// 한국 시간 기준 오늘 0시(UTC 시각)에 offsetDays 일과 hours 시간을 더한다
function kstTime(offsetDays: number, hours: number): Date {
  const now = Date.now();
  const kstMidnight = Math.floor((now + KST) / DAY) * DAY - KST;
  return new Date(kstMidnight + offsetDays * DAY + hours * HOUR);
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

// 평가용 DB가 없으면 만들고, 마이그레이션과 회의실 시드를 적용한다. 여러 번 실행해도 안전하다.
function prepareDatabase() {
  const cwd = join(__dirname, "..", "packages", "db");
  for (const command of ["npx prisma migrate deploy", "npx prisma db seed"]) {
    try {
      execSync(command, { cwd, env: process.env, stdio: "pipe" });
    } catch (e) {
      const { stdout, stderr } = e as { stdout?: Buffer; stderr?: Buffer };
      throw new Error(`평가용 DB 준비 실패 (${command})\n${stdout ?? ""}${stderr ?? ""}`);
    }
  }
}

// 평가 전용 사용자와 고정 예약(픽스처)을 만든다. 평가용 DB의 예약은 모두 지우고 다시 만든다.
async function setupFixtures() {
  const me = await prisma.user.upsert({
    where: { slackId: "U_EVAL_ME" },
    update: {},
    create: { slackId: "U_EVAL_ME", name: "평가 사용자" },
  });
  const other = await prisma.user.upsert({
    where: { slackId: "U_EVAL_OTHER" },
    update: {},
    create: { slackId: "U_EVAL_OTHER", name: "평가 다른 사용자" },
  });
  const rooms = await prisma.room.findMany();
  const roomId = (name: string) => {
    const r = rooms.find((x) => x.name === name);
    if (!r) throw new Error(`회의실 '${name}'이 없습니다. packages/db/prisma/seed.ts를 확인하세요.`);
    return r.id;
  };

  await cleanup();
  // 본인: 내일 10~11시 회의실 A / 다른 사람: 내일 15~16시 회의실 C
  await createReservation({ roomId: roomId("회의실 A"), userId: me.id, startsAt: kstTime(1, 10), endsAt: kstTime(1, 11) });
  await createReservation({ roomId: roomId("회의실 C"), userId: other.id, startsAt: kstTime(1, 15), endsAt: kstTime(1, 16) });
  return me.id;
}

// 평가용 DB의 예약을 모두 지운다 (승인 요청, 노쇼 기록 포함)
async function cleanup() {
  await prisma.approvalRequest.deleteMany();
  await prisma.noShowLog.deleteMany();
  await prisma.reservation.deleteMany();
}

function judge(c: Case, reply: string, pending: Array<{ kind: string; summary: string }>): string[] {
  const fails: string[] = [];
  const e = c.expect;
  const actual = pending[0]?.kind ?? "none";
  if (actual !== e.kind) fails.push(`동작 불일치: 기대 ${e.kind}, 실제 ${actual}`);
  if (pending.length > 1) fails.push(`확인 요청이 ${pending.length}개 등록됨`);
  for (const s of e.has ?? []) if (!pending[0]?.summary.includes(s)) fails.push(`요약에 '${s}' 없음`);
  if (e.any && !e.any.some((s) => reply.includes(s))) fails.push(`답변에 ${JSON.stringify(e.any)} 중 하나도 없음`);
  for (const s of e.all ?? []) if (!reply.includes(s)) fails.push(`답변에 '${s}' 없음`);
  return fails;
}

async function main() {
  let cases: Case[] = readFileSync(join(__dirname, "golden.jsonl"), "utf-8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const idPrefix = arg("id");
  if (idPrefix) cases = cases.filter((c) => c.id.startsWith(idPrefix));
  const limit = Number(arg("limit") ?? 0);
  if (limit > 0) cases = cases.slice(0, limit);
  const concurrency = Math.max(1, Number(arg("concurrency") ?? 2));

  console.log(`평가 시작: ${cases.length}건 (모델 ${process.env.ANTHROPIC_MODEL ?? "기본값"}, 동시 ${concurrency})`);
  prepareDatabase();
  const userId = await setupFixtures();

  const results: Array<{ id: string; message: string; pass: boolean; fails: string[]; reply: string; pending: unknown }> = [];
  let next = 0;
  async function worker() {
    while (next < cases.length) {
      const c = cases[next++];
      try {
        const { reply, pending } = await runAgent({ conversationId: `eval-${c.id}-${Date.now()}`, userId, message: c.message });
        const fails = judge(c, reply, pending);
        results.push({ id: c.id, message: c.message, pass: fails.length === 0, fails, reply, pending });
        console.log(`${fails.length === 0 ? "PASS" : "FAIL"} ${c.id}${fails.length ? ` - ${fails.join("; ")}` : ""}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        results.push({ id: c.id, message: c.message, pass: false, fails: [`실행 오류: ${msg}`], reply: "", pending: [] });
        console.log(`FAIL ${c.id} - 실행 오류: ${msg}`);
      }
    }
  }
  try {
    await Promise.all(Array.from({ length: concurrency }, worker));
  } finally {
    await cleanup();
    await prisma.$disconnect();
  }

  results.sort((a, b) => a.id.localeCompare(b.id));
  const passed = results.filter((r) => r.pass).length;
  const rate = results.length ? Math.round((passed / results.length) * 1000) / 10 : 0;

  // 분류별 통과율 (id의 접두사 기준)
  const byGroup = new Map<string, { pass: number; total: number }>();
  for (const r of results) {
    const g = r.id.split("-")[0];
    const s = byGroup.get(g) ?? { pass: 0, total: 0 };
    s.total++;
    if (r.pass) s.pass++;
    byGroup.set(g, s);
  }
  console.log(`\n통과 ${passed}/${results.length} (${rate}%)`);
  for (const [g, s] of byGroup) console.log(`  ${g}: ${s.pass}/${s.total}`);

  const dir = join(__dirname, "results");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ model: process.env.ANTHROPIC_MODEL ?? "기본값", passed, total: results.length, rate, results }, null, 2));
  console.log(`결과 저장: ${file}`);
  process.exitCode = passed === results.length ? 0 : 1;
}

main();
