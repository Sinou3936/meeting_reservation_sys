import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  ServiceError,
  cancelReservation,
  cancelReservationSchema,
  createReservation,
  createReservationSchema,
  listReservations,
  listReservationsSchema,
  listRooms,
  type ServiceErrorCode,
} from "../services/reservationService";

const STATUS_BY_CODE: Record<ServiceErrorCode, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
};

// Express 4는 async 핸들러의 에러를 잡지 못하므로 감싸서 에러 응답으로 변환한다.
const handle =
  (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, _next: NextFunction) => {
    fn(req, res).catch((e: unknown) => {
      if (e instanceof z.ZodError) {
        res.status(400).json({ error: "INVALID", details: z.flattenError(e) });
      } else if (e instanceof ServiceError) {
        res.status(STATUS_BY_CODE[e.code]).json({ error: e.code, message: e.message });
      } else {
        console.error("예상하지 못한 오류", e);
        res.status(500).json({ error: "INTERNAL" });
      }
    });
  };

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
