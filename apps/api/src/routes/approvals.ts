import { Router } from "express";
import {
  decideApproval,
  decideApprovalSchema,
  listApprovals,
  listApprovalsSchema,
} from "../services/approvalService";
import { notifyRequesterOfDecision } from "../services/slackNotifier";
import { handle } from "./http";

export const approvalsRouter = Router();

// 승인 대기 목록 (관리자 전용). 인증이 붙기 전까지는 slackId로 관리자 여부를 확인한다.
approvalsRouter.get(
  "/approvals",
  handle(async (req, res) => {
    const input = listApprovalsSchema.parse(req.query);
    res.json(await listApprovals(input));
  }),
);

for (const [action, status] of [
  ["approve", "APPROVED"],
  ["reject", "REJECTED"],
] as const) {
  approvalsRouter.post(
    `/approvals/:id/${action}`,
    handle(async (req, res) => {
      const input = decideApprovalSchema.parse({ approvalId: req.params.id, slackId: req.body?.slackId });
      const result = await decideApproval(input, status);
      // 신청자 알림은 응답을 기다리지 않고 보낸다
      void notifyRequesterOfDecision(result);
      res.json(result);
    }),
  );
}
