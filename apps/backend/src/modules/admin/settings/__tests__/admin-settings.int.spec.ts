import { randomUUID } from 'node:crypto';

import {
    ADMIN_SETTINGS_CONFIRMATION,
    type IAdminSettings,
    type IAdminSettingsReceipt,
    type TAdminSettingsCommand,
} from '@pickflick/contracts';

import { readApplicationSettings } from '../../../../database/application-settings.js';
import {
    createUser,
    type ITestApi,
    startTestApi,
    withFailingInsert,
} from '../../../../testing/integration.js';
import { removeUsers } from '../../../../testing/remove-users.js';
import { getClubEntitlements } from '../../../clubs/access/club-tiers.js';

describe('AdminSettingsService', () => {
    let api: ITestApi;
    let adminId: string;
    let userId: string;
    let initial: Awaited<ReturnType<typeof readApplicationSettings>>;
    const clubIds: string[] = [];

    beforeAll(async () => {
        api = await startTestApi();
        initial = await readApplicationSettings(api.prisma);
    });
    beforeEach(async () => {
        adminId = await createUser(api.prisma);
        userId = await createUser(api.prisma);
        await api.prisma.user.update({ where: { id: adminId }, data: { appRole: 'APP_ADMIN' } });
    });
    afterEach(async () => {
        vi.restoreAllMocks();
        await api.prisma.applicationSettings.update({
            where: { id: 1 },
            data: { ...initial.values, revision: initial.revision },
        });
        await api.prisma.adminAuditEvent.deleteMany({ where: { actorId: adminId } });
        await api.prisma.membership.deleteMany({ where: { clubId: { in: clubIds } } });
        await api.prisma.club.deleteMany({ where: { id: { in: clubIds } } });
        clubIds.length = 0;
        await removeUsers(api.prisma, [adminId, userId]);
    });
    afterAll(async () => api.close());

    function command(values: Partial<TAdminSettingsCommand['values']> = {}): TAdminSettingsCommand {
        return {
            requestId: randomUUID(),
            expectedRevision: initial.revision,
            confirmation: ADMIN_SETTINGS_CONFIRMATION,
            values: { ...initial.values, ...values },
        };
    }
    const save = (body: unknown, actorId = adminId) =>
        api.request('/admin/settings', { method: 'PUT', userId: actorId, json: body });

    it('should authorize before disclosing settings, reject selectors and validate strict typed commands', async () => {
        await api.expectStatus(401, '/admin/settings');
        await api.expectStatus(403, '/admin/settings', { userId });
        expect((await save(command(), userId)).status).toBe(403);
        for (const body of [
            { ...command(), confirmation: 'SAVE' },
            { ...command(), appRole: 'APP_ADMIN' },
            command({ freeMemberLimit: 51 }),
            command({ freeMemberLimit: 2.5 }),
            { ...command(), values: { ...initial.values, auditRetentionDays: 365 } },
            { ...command(), values: { ...initial.values, requireVerifiedEmail: false } },
        ])
            expect((await save(body)).status).toBe(400);
        await api.expectStatus(400, '/admin/settings?actorId=forged', { userId: adminId });
        const response = await api.expectStatus(200, '/admin/settings', { userId: adminId });
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        const projection = (await response.json()) as IAdminSettings;
        expect(projection.values).toEqual(initial.values);
        expect(projection.indicators.catalog).toMatchObject({
            provider: 'poiskkino-thetvdb',
            enabled: false,
        });
        expect(JSON.stringify(projection)).not.toMatch(/providerSubject|apiKey|secret|email@/u);
    });

    it('should persist before and after values atomically, replay old receipts without reversing later work and reject stale edits', async () => {
        const first = command({
            freeMemberLimit: 10,
            catalogRefreshHours: 12,
            auditRetentionDays: 60,
        });
        const saved = (await (await save(first)).json()) as IAdminSettingsReceipt;
        expect(saved).toMatchObject({
            revision: initial.revision + 1,
            changed: true,
            values: first.values,
        });
        const second = { ...command({ freeMemberLimit: 12 }), expectedRevision: saved.revision };
        expect((await save(second)).status).toBe(200);
        expect(
            await (await save({ ...first, requestId: first.requestId.toUpperCase() })).json(),
        ).toEqual(saved);
        expect((await readApplicationSettings(api.prisma)).values.freeMemberLimit).toBe(12);
        expect((await save({ ...first, values: initial.values })).status).toBe(409);
        expect((await save(command())).status).toBe(409);
        const receipt = await api.prisma.adminAuditEvent.findUniqueOrThrow({
            where: { id: first.requestId },
        });
        expect(receipt).toMatchObject({
            action: 'SETTINGS_UPDATED',
            settingsBefore: initial.values,
            settingsAfter: first.values,
        });
        await expect(
            api.prisma.adminAuditEvent.update({
                where: { id: first.requestId },
                data: { changed: false },
            }),
        ).rejects.toThrow();
    });

    it('should serialize two Admin edits and roll back settings when the audit insert fails', async () => {
        await withFailingInsert(
            api.prisma,
            'AdminAuditEvent',
            `NEW."actorId" = '${adminId}'::uuid`,
            async () => {
                expect((await save(command({ maintenanceMode: true }))).status).toBe(500);
                expect(await readApplicationSettings(api.prisma)).toEqual(initial);
            },
        );
        const responses = await Promise.all([
            save(command({ freeMemberLimit: 9 })),
            save(command({ freeMemberLimit: 11 })),
        ]);
        expect(responses.map((response) => response.status).sort((a, b) => a - b)).toEqual([
            200, 409,
        ]);
        await api.prisma.user.update({ where: { id: adminId }, data: { appRole: 'USER' } });
        expect((await save(command())).status).toBe(403);
    });

    it('should snapshot only new Club Free limits and keep Pro entitlements unchanged', async () => {
        const createClub = async () => {
            const club = await api.prisma.club.create({
                data: {
                    id: randomUUID(),
                    name: 'Settings fixture',
                    memberships: { create: { id: randomUUID(), userId, role: 'ADMIN' } },
                },
            });
            clubIds.push(club.id);
            return club;
        };
        const existing = await createClub();
        expect((await save(command({ freeMemberLimit: 10 }))).status).toBe(200);
        const created = await createClub();
        expect((await getClubEntitlements(api.prisma, existing.id)).memberLimit).toBe(8);
        expect((await getClubEntitlements(api.prisma, created.id)).memberLimit).toBe(10);
        const freeUsage = {
            clubs: expect.arrayContaining([
                expect.objectContaining({ id: existing.id, freeMemberLimit: 8, memberLimit: 8 }),
                expect.objectContaining({ id: created.id, freeMemberLimit: 10, memberLimit: 10 }),
            ]),
        };
        for (const path of ['/billing', '/billing/free-club']) {
            const response = await api.expectStatus(200, path, { userId });
            expect(await response.json()).toMatchObject({ plan: 'FREE', usage: freeUsage });
        }
        await api.prisma.subscription.create({
            data: { userId, status: 'ACTIVE', paidThrough: new Date(Date.now() + 86400000) },
        });
        expect((await getClubEntitlements(api.prisma, created.id)).memberLimit).toBe(16);
        const response = await api.expectStatus(200, '/billing/free-club', { userId });
        expect(await response.json()).toMatchObject({
            plan: 'PRO',
            usage: {
                clubs: expect.arrayContaining([
                    expect.objectContaining({
                        id: existing.id,
                        freeMemberLimit: 8,
                        memberLimit: 16,
                    }),
                    expect.objectContaining({
                        id: created.id,
                        freeMemberLimit: 10,
                        memberLimit: 16,
                    }),
                ]),
            },
        });
    });
});
