import 'reflect-metadata';

import {
    loadDatabaseEnvironment,
    loadNotificationSignalEnvironment,
} from '@pickflick/config/environment';
import { createDatabaseClient } from '@pickflick/database';

import { AdminAuditRetention } from './modules/admin/settings/admin-audit-retention.js';
import { ClubInactivity } from './modules/clubs/inactivity/club-inactivity.js';
import { NotificationSignals } from './modules/notifications/notification-signals.js';
import { Transactions } from './modules/notifications/transactions.js';
import { NominationDeadlines } from './modules/sessions/nominations/nomination-deadlines.js';
import { runPollingWorker } from './workers/polling-worker.js';

await runPollingWorker({
    name: 'deadline',
    start: async (logger) => {
        const prisma = createDatabaseClient(loadDatabaseEnvironment().databaseUrl);
        const signals = new NotificationSignals(loadNotificationSignalEnvironment());
        // Outside Nest, the worker calls the module lifecycle hooks itself.
        signals.onModuleInit();
        await prisma.$queryRaw`SELECT 1`;
        const transactions = new Transactions(prisma, signals);
        const retention = new AdminAuditRetention(prisma);
        const inactivity = new ClubInactivity(prisma, transactions, (fields) => {
            if (fields.event === 'inactivity.failure') logger.error(fields);
            else logger.info(fields);
        });
        const deadlines = new NominationDeadlines(
            prisma,
            (fields) => {
                if (fields.event === 'deadline.failure') logger.error(fields);
                else logger.info(fields);
            },
            transactions,
        );
        return {
            runOnce: async (now, signal) => {
                await deadlines.runOnce(now, signal);
                await inactivity.runOnce(now, signal);
                await retention.runOnce(now, signal);
            },
            stop: async () => {
                signals.onModuleDestroy();
                await prisma.$disconnect();
            },
        };
    },
});
