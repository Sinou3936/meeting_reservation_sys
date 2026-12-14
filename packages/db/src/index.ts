import { PrismaClient } from "@prisma/client";

// 개발 중 핫리로드 시 커넥션 중복 방지
const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") g.prisma = prisma;

export * from "@prisma/client";
