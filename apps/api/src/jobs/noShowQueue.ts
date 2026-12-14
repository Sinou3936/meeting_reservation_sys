import { prisma, ReservationStatus } from "@app/db";
import { Queue, Worker, type Job } from "bullmq";
import { checkInDeadline, releaseIfNoShow } from "../services/checkInService";
import { notifyNoShowReleased, sendCheckInReminder } from "../services/slackNotifier";

// 노쇼 지연 작업. 작업은 Redis에 남으므로 서버를 재시작해도 유지된다.
const QUEUE_NAME = "reservation-noshow";
const DAY_SECONDS = 24 * 60 * 60;

type JobData = { reservationId: string };
type JobName = "remind" | "release";

const connection = () => ({ url: process.env.REDIS_URL ?? "redis://localhost:6379" });

let queue: Queue<JobData, void, JobName> | undefined;
function getQueue() {
  if (!queue) {
    queue = new Queue<JobData, void, JobName>(QUEUE_NAME, {
      connection: connection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 10_000 },
        // 완료 기록을 남겨 두어야 재시작 때 같은 작업(체크인 알림)이 다시 실행되지 않는다
        removeOnComplete: { age: 7 * DAY_SECONDS },
        // 실패한 작업은 지워서 재시작 때 다시 등록할 수 있게 한다
        removeOnFail: true,
      },
    });
    queue.on("error", (e) => console.error("노쇼 큐 오류", e.message));
  }
  return queue;
}

// 확정된 예약에 체크인 알림(시작 시각)과 노쇼 검사(마감 시각) 작업을 등록한다.
// jobId에 시각을 넣어, 같은 작업은 한 번만 등록되고 기준 시간이 바뀌면 새로 등록된다.
export async function scheduleNoShow(reservationId: string): Promise<void> {
  const reservation = await prisma.reservation.findUnique({
    where: { id: reservationId },
    include: { approval: true },
  });
  if (!reservation || reservation.status !== ReservationStatus.CONFIRMED || reservation.checkedIn) return;

  const now = Date.now();
  const startsAt = reservation.startsAt.getTime();
  const deadline = checkInDeadline(reservation.startsAt, reservation.approval?.decidedAt).getTime();

  // 마감이 이미 지났다면 알림은 의미가 없으므로 보내지 않는다
  if (now < deadline) {
    await getQueue().add("remind", { reservationId }, {
      jobId: `remind-${reservationId}-${startsAt}`,
      delay: Math.max(startsAt - now, 0),
    });
  }
  await getQueue().add("release", { reservationId }, {
    jobId: `release-${reservationId}-${deadline}`,
    delay: Math.max(deadline - now, 0),
  });
}

async function handleJob(job: Job<JobData, void, JobName>) {
  const { reservationId } = job.data;
  if (job.name === "remind") {
    await sendCheckInReminder(reservationId);
    return;
  }
  const released = await releaseIfNoShow(reservationId);
  if (released) {
    console.log(`노쇼 반납: ${reservationId}`);
    await notifyNoShowReleased(released);
  }
}

// 워커를 시작하고, 서버가 꺼져 있던 동안이나 Redis가 초기화된 경우를 위해 DB 기준으로 다시 등록한다.
export async function startNoShowJobs(): Promise<void> {
  const worker = new Worker<JobData, void, JobName>(QUEUE_NAME, handleJob, {
    connection: { ...connection(), maxRetriesPerRequest: null },
  });
  worker.on("error", (e) => console.error("노쇼 워커 오류", e.message));
  worker.on("failed", (job, e) => console.error(`노쇼 작업 실패 ${job?.id}`, e.message));

  const targets = await prisma.reservation.findMany({
    where: { status: ReservationStatus.CONFIRMED, checkedIn: false, endsAt: { gt: new Date() } },
    select: { id: true },
  });
  for (const { id } of targets) await scheduleNoShow(id);
  console.log(`노쇼 작업 시작 (대상 예약 ${targets.length}건)`);
}
