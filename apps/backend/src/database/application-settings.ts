import { adminSettingsValuesSchema } from '@pickflick/contracts';
import type { Prisma } from '@pickflick/database';

export async function readApplicationSettings(database: Prisma.TransactionClient) {
    const row = await database.applicationSettings.findUniqueOrThrow({
        where: { id: 1 },
        select: {
            revision: true,
            allowRegistrations: true,
            maintenanceMode: true,
            freeMemberLimit: true,
            catalogRefreshHours: true,
            auditRetentionDays: true,
        },
    });
    const { revision, ...values } = row;
    return { revision, values: adminSettingsValuesSchema.parse(values) };
}
