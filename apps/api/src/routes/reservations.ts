import { Router } from "express";
import { checkIn, checkInSchema } from "../services/checkInService";
import {
  cancelReservation,
  cancelReservationSchema,
  createReservation,
  createReservationSchema,
  listReservations,
  listReservationsSchema,
  listRooms,
} from "../services/reservationService";
import { notifyApprovalRequested } from "../services/slackNotifier";
import { handle } from "./http";

export const reservationsRouter = Router();

reservationsRouter.get(
  "/rooms",
  handle(async (_req, res) => {
    res.json(await listRooms());
  }),
);

reservationsRouter.get(
  "/reservations",
  handle(async (req, res) => {
    const input = listReservationsSchema.parse(req.query);
    res.json(await listReservations(input));
  }),
);

reservationsRouter.post(
  "/reservations",
  handle(async (req, res) => {
    const input = createReservationSchema.parse(req.body);
    const reservation = await createReservation(input);
    // 새 예약이 신청되면 관리자에게 승인 요청을 보낸다 (응답을 기다리지 않는다)
    void notifyApprovalRequested(reservation.id);
    res.status(201).json(reservation);
  }),
);

// 체크인 (본인의 확정된 예약, 시작 10분 전부터 마감까지)
reservationsRouter.post(
  "/reservations/:id/check-in",
  handle(async (req, res) => {
    const input = checkInSchema.parse({ reservationId: req.params.id, userId: req.body?.userId });
    res.json(await checkIn(input));
  }),
);

// 본인 확인을 위해 body의 userId를 받는다 (인증이 붙기 전까지의 임시 방식)
reservationsRouter.post(
  "/reservations/:id/cancel",
  handle(async (req, res) => {
    const input = cancelReservationSchema.parse({ reservationId: req.params.id, userId: req.body?.userId });
    res.json(await cancelReservation(input));
  }),
);
