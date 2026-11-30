import type { Prisma } from '@pickflick/database';

/** Call inside a successful member command while holding the Club lock. */
export async function recordClubActivity(
    tx: Prisma.TransactionClient,
    clubId: string,
    now = new Date(),
): Promise<void> {
    await tx.$executeRaw`
        UPDATE "Club" SET "lastActivityAt" = GREATEST("lastActivityAt", ${now})
        WHERE id = ${clubId}::uuid
    `;
}
