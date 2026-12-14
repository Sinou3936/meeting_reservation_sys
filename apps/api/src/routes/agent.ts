import { Router } from "express";
import { z } from "zod";
import { runAgent } from "../agent/agent";
import { executePending, takePending } from "../agent/pendingActions";
import { notifyApprovalRequested } from "../services/slackNotifier";
import { handle } from "./http";

const chatSchema = z.object({
  conversationId: z.string().min(1).max(100),
  userId: z.string().min(1),
  message: z.string().min(1).max(2000),
});

const decisionSchema = z.object({
  actionId: z.string().min(1),
  userId: z.string().min(1),
});

export const agentRouter = Router();

agentRouter.post(
  "/agent/chat",
  handle(async (req, res) => {
    const input = chatSchema.parse(req.body);
    res.json(await runAgent(input));
  }),
);

// 사용자가 확인 버튼을 눌렀을 때만 모델이 제안한 동작이 실제로 실행된다
agentRouter.post(
  "/agent/confirm",
  handle(async (req, res) => {
    const { actionId, userId } = decisionSchema.parse(req.body);
    const action = takePending(actionId, userId);
    const result = await executePending(action);
    // 새 예약이 신청되면 관리자에게 승인 요청을 보낸다 (응답을 기다리지 않는다)
    if (action.kind === "create") void notifyApprovalRequested(result.id);
    res.json({ status: "executed", kind: action.kind, summary: action.summary, result });
  }),
);

agentRouter.post(
  "/agent/reject",
  handle(async (req, res) => {
    const { actionId, userId } = decisionSchema.parse(req.body);
    const action = takePending(actionId, userId);
    res.json({ status: "rejected", kind: action.kind, summary: action.summary });
  }),
);
