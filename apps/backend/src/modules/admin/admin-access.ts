import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@pickflick/database';

export async function assertAppAdmin(tx: Prisma.TransactionClient, actorId: string) {
    const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: { status: true, appRole: true },
    });
    if (actor?.status !== 'ACTIVE' || actor.appRole !== 'APP_ADMIN') throw new ForbiddenException();
}
