import Anthropic from "@anthropic-ai/sdk";
import type { Request, Response } from "express";
import { z } from "zod";
import { ServiceError, type ServiceErrorCode } from "../services/reservationService";

const STATUS_BY_CODE: Record<ServiceErrorCode, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  CONFLICT: 409,
};

// Express 4는 async 핸들러의 에러를 잡지 못하므로 감싸서 에러 응답으로 변환한다.
export const handle = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response) => {
  fn(req, res).catch((e: unknown) => {
    if (e instanceof z.ZodError) {
      res.status(400).json({ error: "INVALID", details: z.flattenError(e) });
    } else if (e instanceof ServiceError) {
      res.status(STATUS_BY_CODE[e.code]).json({ error: e.code, message: e.message });
    } else if (e instanceof Anthropic.APIError) {
      // 외부 AI 호출 실패. 상세 내용은 로그에만 남기고 응답에는 노출하지 않는다.
      console.error("Anthropic API 오류", e.status, e.message);
      res.status(502).json({ error: "UPSTREAM", message: "AI 응답을 가져오지 못했습니다. 잠시 후 다시 시도해 주세요." });
    } else {
      console.error("예상하지 못한 오류", e);
      res.status(500).json({ error: "INTERNAL" });
    }
  });
};
