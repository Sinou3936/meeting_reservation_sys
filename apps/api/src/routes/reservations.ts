import { Router } from "express";
import {
  cancelReservation,
  cancelReservationSchema,
  createReservation,
  createReservationSchema,
  listReservations,
  listReservationsSchema,
  listRooms,
} from "../services/reservationService";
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
    res.status(201).json(await createReservation(input));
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
