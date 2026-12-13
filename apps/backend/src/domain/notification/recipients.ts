import type { PrismaService } from "../../prisma/prisma.service.js";

/** Every personal_CATT account (the service keeps only the active ones when notifying). */
export async function staffIds(prisma: PrismaService): Promise<string[]> {
  const rows = await prisma.user.findMany({
    where: { type: "PERSONAL_CATT", deletedAt: null },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}
