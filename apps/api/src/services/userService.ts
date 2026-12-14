import { prisma, Prisma } from "@app/db";
import { z } from "zod";

export const slackUserSchema = z.object({
  slackId: z.string().regex(/^[A-Za-z0-9_]{1,50}$/, "올바르지 않은 Slack 사용자 ID입니다"),
});

export type SlackUserInput = z.output<typeof slackUserSchema>;

// Slack 표시 이름을 가져오지 않으므로 신규 사용자의 이름은 고정값으로 둔다 (식별은 slackId로 한다)
const DEFAULT_NAME = "Slack 사용자";

// slackId에 해당하는 사용자를 찾고, 없으면 만든다.
export async function ensureSlackUser({ slackId }: SlackUserInput) {
  try {
    return await prisma.user.upsert({
      where: { slackId },
      update: {},
      create: { slackId, name: DEFAULT_NAME },
    });
  } catch (e) {
    // 같은 사용자의 첫 요청이 동시에 들어와 생성이 겹친 경우, 먼저 만들어진 사용자를 사용한다
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return prisma.user.findUniqueOrThrow({ where: { slackId } });
    }
    throw e;
  }
}
