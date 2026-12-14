import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import {
  ServiceError,
  cancelReservationSchema,
  createReservationSchema,
  listReservations,
  listReservationsSchema,
  listRooms,
} from "../services/reservationService";
import { addPending, type PendingAction } from "./pendingActions";
import { formatKst, toKstIso } from "./time";

export type ToolContext = {
  // 호출한 사용자. 모델이 정하지 못하고 서버가 주입한다.
  userId: string;
  // 확인 대기 동작이 만들어지면 호출된다. 응답에 담아 클라이언트에 전달하는 용도.
  onPropose: (action: PendingAction) => void;
};

const ISO_HINT = "한국 시간 기준 ISO 8601, 초까지 포함 (예: 2026-12-15T14:00:00+09:00)";

// 예상 가능한 실패는 메시지를 모델에 그대로 돌려주고, 그 외는 상세를 숨긴다.
async function guard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ServiceError) throw new Error(e.message);
    if (e instanceof z.ZodError) {
      const { formErrors, fieldErrors } = z.flattenError(e);
      throw new Error(`입력이 올바르지 않습니다: ${JSON.stringify({ formErrors, fieldErrors })}`);
    }
    console.error("tool 실행 중 예상하지 못한 오류", e);
    throw new Error("내부 오류가 발생했습니다.");
  }
}

export function buildTools(ctx: ToolContext) {
  const listRoomsTool = betaZodTool({
    name: "list_rooms",
    description:
      "회의실 목록(ID, 이름, 수용 인원)을 조회한다. 사용자가 회의실 이름으로 말했을 때 ID를 찾거나, 어떤 회의실이 있는지 물을 때 호출한다.",
    inputSchema: z.object({}),
    run: () =>
      guard(async () => {
        const rooms = await listRooms();
        return JSON.stringify(rooms.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity })));
      }),
  });

  const listReservationsTool = betaZodTool({
    name: "list_reservations",
    description:
      "예약 현황을 조회한다. 특정 방이나 시간대가 비어 있는지 확인하거나, 사용자 본인의 예약 목록과 예약 ID를 찾을 때 호출한다. " +
      "상태를 지정하지 않으면 진행 중(PENDING, CONFIRMED)인 예약만 나온다. isMine이 true인 것이 사용자 본인의 예약이다. " +
      "from, to, status를 모두 생략하면 아직 끝나지 않은 예약만 나온다. 지난 예약을 물으면 from과 to로 과거 구간을 지정한다.",
    inputSchema: z.object({
      roomId: z.string().optional().describe("회의실 ID (list_rooms로 확인)"),
      from: z.string().optional().describe(`조회 구간 시작. ${ISO_HINT}`),
      to: z.string().optional().describe(`조회 구간 끝. ${ISO_HINT}`),
      status: z.enum(["PENDING", "CONFIRMED", "CANCELLED", "NO_SHOW"]).optional().describe("예약 상태"),
    }),
    run: (input) =>
      guard(async () => {
        const query = listReservationsSchema.parse(input);
        // 조건 없이 조회하면 지난 예약은 뺀다. 지난 예약이 쌓여 조회 상한에 걸리는 것도 막는다.
        if (!query.from && !query.to && !query.status) query.from = new Date();
        const reservations = await listReservations(query);
        // 다른 사람의 사용자 ID는 노출하지 않고 본인 여부만 알려준다
        return JSON.stringify(
          reservations.map((r) => ({
            id: r.id,
            roomId: r.roomId,
            startsAt: toKstIso(r.startsAt),
            endsAt: toKstIso(r.endsAt),
            status: r.status,
            isMine: r.userId === ctx.userId,
          })),
        );
      }),
  });

  const createReservationTool = betaZodTool({
    name: "create_reservation",
    description:
      "회의실 예약을 요청한다. 회의실, 시작 시각, 종료 시각이 모두 정해졌을 때 호출한다. " +
      "이 tool은 예약을 확정하지 않고 사용자의 확인을 기다리는 요청만 등록한다. 사용자가 확인 버튼을 눌러야 실제 예약이 진행된다.",
    inputSchema: z.object({
      roomId: z.string().describe("회의실 ID (list_rooms로 확인)"),
      startsAt: z.string().describe(`시작 시각. ${ISO_HINT}`),
      endsAt: z.string().describe(`종료 시각. ${ISO_HINT}`),
    }),
    run: (input) =>
      guard(async () => {
        const parsed = createReservationSchema.parse({ ...input, userId: ctx.userId });
        const { roomId, startsAt, endsAt } = parsed;

        const room = (await listRooms()).find((r) => r.id === roomId);
        if (!room) throw new ServiceError("NOT_FOUND", "존재하지 않는 회의실입니다. list_rooms로 ID를 다시 확인하세요.");

        // 이미 불가능한 요청이면 사용자에게 확인을 받기 전에 알려준다
        const overlap = await listReservations({ roomId, from: startsAt, to: endsAt });
        if (overlap.length > 0) throw new ServiceError("CONFLICT", "해당 시간대에 이미 예약이 있습니다.");

        const action = addPending({
          kind: "create",
          userId: ctx.userId,
          input: parsed,
          summary: `${room.name}, ${formatKst(startsAt)} ~ ${formatKst(endsAt)}`,
        });
        ctx.onPropose(action);
        return `확인 대기 중입니다. 아직 예약되지 않았습니다. 사용자에게 아래 내용을 안내하고 확인 버튼을 눌러 달라고 하세요.\n${action.summary}`;
      }),
  });

  const cancelReservationTool = betaZodTool({
    name: "cancel_reservation",
    description:
      "사용자 본인의 예약 취소를 요청한다. 취소할 예약이 특정되었을 때 호출하며, 예약 ID는 list_reservations로 찾는다. " +
      "이 tool은 예약을 취소하지 않고 사용자의 확인을 기다리는 요청만 등록한다. 사용자가 확인 버튼을 눌러야 실제로 취소된다.",
    inputSchema: z.object({
      reservationId: z.string().describe("취소할 예약 ID (list_reservations로 확인)"),
    }),
    run: (input) =>
      guard(async () => {
        const parsed = cancelReservationSchema.parse({ reservationId: input.reservationId, userId: ctx.userId });

        const mine = await listReservations({ userId: ctx.userId, from: new Date() });
        const reservation = mine.find((r) => r.id === parsed.reservationId);
        if (!reservation) {
          throw new ServiceError("NOT_FOUND", "본인의 진행 중인 예약 중에 해당 ID가 없습니다. 이미 끝난 예약은 취소할 수 없습니다.");
        }
        const room = (await listRooms()).find((r) => r.id === reservation.roomId);

        const action = addPending({
          kind: "cancel",
          userId: ctx.userId,
          input: parsed,
          summary: `${room?.name ?? "회의실"}, ${formatKst(reservation.startsAt)} ~ ${formatKst(reservation.endsAt)} 예약 취소`,
        });
        ctx.onPropose(action);
        return `확인 대기 중입니다. 아직 취소되지 않았습니다. 사용자에게 아래 내용을 안내하고 확인 버튼을 눌러 달라고 하세요.\n${action.summary}`;
      }),
  });

  return [listRoomsTool, listReservationsTool, createReservationTool, cancelReservationTool];
}
