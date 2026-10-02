import type { Prisma } from "@prisma/client";
import { AnswerSource } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { currentUserId } from "../lib/requestContext.js";

export { AnswerSource };

/**
 * Persist a generated answer row (`Answer` model).
 * The row belongs to the signed-in user of the current request; with no
 * signed-in user it is stored without an owner and is listed to no one.
 */
export async function persistAnswer(args: {
  questionId?: string | null;
  source: AnswerSource;
  payload: unknown;
}) {
  return prisma.answer.create({
    data: {
      questionId: args.questionId ?? undefined,
      source: args.source,
      payload: args.payload as Prisma.InputJsonValue,
      userId: currentUserId() ?? undefined
    }
  });
}

/** Fire-and-forget; logs errors without throwing to callers. */
export function persistAnswerSafe(args: Parameters<typeof persistAnswer>[0]) {
  void persistAnswer(args).catch((e) => {
    console.warn("[persistAnswer]", e);
  });
}

/** Newest saved answers of one user. */
export async function listAnswersForUser(userId: string, limit: number) {
  return prisma.answer.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: limit,
    select: { id: true, questionId: true, source: true, createdAt: true, payload: true }
  });
}

/** Remove one stored answer, only if it belongs to this user. */
export async function deleteAnswerById(id: string, userId: string): Promise<boolean> {
  const trimmed = id.trim();
  if (!trimmed) return false;
  const result = await prisma.answer.deleteMany({ where: { id: trimmed, userId } });
  return result.count > 0;
}
