import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type { TRuntimeEnvironment } from '@pickflick/config/environment';
import {
    adminSettingsValuesSchema,
    type IAdminSettings,
    type IAdminSettingsReceipt,
    type TAdminSettingsCommand,
    type TAdminSettingsValues,
} from '@pickflick/contracts';

import { RUNTIME_ENVIRONMENT } from '../../../config/runtime.module.js';
import { readApplicationSettings } from '../../../database/application-settings.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { assertAppAdmin } from '../admin-access.js';

const SETTINGS_TARGET_ID = '00000000-0000-4000-8000-000000000078';
const DAY_MS = 86_400_000;

@Injectable()
export class AdminSettingsService {
    constructor(
        private readonly prisma: PrismaService,
        @Inject(RUNTIME_ENVIRONMENT) private readonly environment: TRuntimeEnvironment,
    ) {}

    get(actorId: string): Promise<IAdminSettings> {
        return this.prisma.$transaction(
            async (tx) => {
                await assertAppAdmin(tx, actorId);
                const settings = await readApplicationSettings(tx);
                const now = new Date();
                const cutoff = new Date(
                    now.getTime() - settings.values.auditRetentionDays * DAY_MS,
                );
                const [
                    search,
                    details,
                    dueNominations,
                    pendingEmails,
                    failedEmails,
                    pendingBilling,
                    cleanup,
                    eligibleEvents,
                ] = await Promise.all([
                    tx.movieSearchCache.aggregate({ _max: { fetchedAt: true } }),
                    tx.movieDetailsCache.aggregate({ _max: { fetchedAt: true } }),
                    tx.session.count({
                        where: {
                            phase: 'NOMINATION',
                            deadlineAt: { lte: now },
                            club: { lifecycle: 'ACTIVE', deletedAt: null },
                        },
                    }),
                    tx.notificationEmailDelivery.count({ where: { status: 'PENDING' } }),
                    tx.notificationEmailDelivery.count({ where: { status: 'FAILED' } }),
                    tx.billingEvent.count({ where: { state: 'PENDING' } }),
                    tx.adminAuditCleanup.findUniqueOrThrow({ where: { id: 1 } }),
                    tx.adminAuditEvent.count({ where: { createdAt: { lt: cutoff } } }),
                ]);
                const writes = [search._max.fetchedAt, details._max.fetchedAt].flatMap((date) =>
                    date ? [date.getTime()] : [],
                );
                return {
                    ...settings,
                    generatedAt: now.toISOString(),
                    indicators: {
                        catalog: {
                            provider: this.environment.catalog.provider,
                            enabled:
                                this.environment.catalog.provider === 'tmdb'
                                    ? this.environment.tmdb.enabled
                                    : this.environment.poiskkino.enabled,
                            lastCacheWriteAt: writes.length
                                ? new Date(Math.max(...writes)).toISOString()
                                : null,
                        },
                        jobs: { dueNominations, pendingEmails, failedEmails, pendingBilling },
                        retention: {
                            lastCompletedAt: cleanup.lastCompletedAt?.toISOString() ?? null,
                            deletedEvents: cleanup.deletedEvents,
                            eligibleEvents,
                        },
                    },
                };
            },
            { isolationLevel: 'RepeatableRead' },
        );
    }

    update(actorId: string, command: TAdminSettingsCommand): Promise<IAdminSettingsReceipt> {
        return this.prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${actorId}::uuid FOR SHARE`;
            await assertAppAdmin(tx, actorId);
            // This singleton lock serializes settings writes, receipt lookup and retention cleanup.
            await tx.$queryRaw`SELECT id FROM "ApplicationSettings" WHERE id = 1 FOR UPDATE`;
            const previous = await tx.adminAuditEvent.findUnique({
                where: { id: command.requestId },
            });
            if (previous) {
                if (
                    previous.actorId !== actorId ||
                    previous.action !== 'SETTINGS_UPDATED' ||
                    previous.settingsRevision !== command.expectedRevision + 1 ||
                    !sameValues(
                        adminSettingsValuesSchema.parse(previous.settingsAfter),
                        command.values,
                    )
                )
                    throw new ConflictException({ reason: 'REQUEST_REUSED' });
                return {
                    eventId: previous.id,
                    revision: previous.settingsRevision,
                    values: command.values,
                    changed: previous.changed,
                };
            }
            const current = await readApplicationSettings(tx);
            if (current.revision !== command.expectedRevision)
                throw new ConflictException({ reason: 'SETTINGS_CHANGED' });
            const hasChanged = !sameValues(current.values, command.values);
            const updated = await tx.applicationSettings.update({
                where: { id: 1 },
                data: { ...command.values, revision: { increment: 1 } },
            });
            await tx.adminAuditEvent.create({
                data: {
                    id: command.requestId,
                    actorId,
                    targetId: SETTINGS_TARGET_ID,
                    action: 'SETTINGS_UPDATED',
                    changed: hasChanged,
                    revokedSessions: 0,
                    settingsBefore: current.values,
                    settingsAfter: command.values,
                    settingsRevision: updated.revision,
                },
            });
            return {
                eventId: command.requestId,
                revision: updated.revision,
                values: command.values,
                changed: hasChanged,
            };
        });
    }
}

function sameValues(left: TAdminSettingsValues, right: TAdminSettingsValues) {
    return (
        left.allowRegistrations === right.allowRegistrations &&
        left.maintenanceMode === right.maintenanceMode &&
        left.freeMemberLimit === right.freeMemberLimit &&
        left.catalogRefreshHours === right.catalogRefreshHours &&
        left.auditRetentionDays === right.auditRetentionDays
    );
}
