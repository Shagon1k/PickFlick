import {
    adminSettingsCommandSchema,
    type IAdminSettings,
    type IAdminSettingsReceipt,
} from '@pickflick/contracts';

import {
    readJson,
    rejectMethod,
    sendError,
    sendJson,
    type TMockRequest,
    type TMockResponse,
} from './mock-http.ts';

const settingsByToken = new Map<string, IAdminSettings>();
const receipts = new Map<string, IAdminSettingsReceipt>();

function getSettings(token: string): IAdminSettings {
    let data = settingsByToken.get(token);
    if (!data) {
        data = {
            revision: 0,
            values: {
                allowRegistrations: true,
                maintenanceMode: false,
                freeMemberLimit: 8,
                catalogRefreshHours: 24,
                auditRetentionDays: 90,
            },
            generatedAt: '2026-12-04T12:00:00.000Z',
            indicators: {
                catalog: {
                    provider: 'poiskkino-thetvdb',
                    enabled: true,
                    lastCacheWriteAt: '2026-12-04T11:00:00.000Z',
                },
                jobs: { dueNominations: 2, pendingEmails: 3, failedEmails: 1, pendingBilling: 0 },
                retention: {
                    lastCompletedAt: token.includes('never') ? null : '2026-12-04T11:45:00.000Z',
                    deletedEvents: 12,
                    eligibleEvents: 0,
                },
            },
        };
        settingsByToken.set(token, data);
    }
    return data;
}

export function handleAdminSettings(request: TMockRequest, response: TMockResponse, token: string) {
    if (request.method === 'GET') {
        if (token.includes('loading'))
            setTimeout(() => sendJson(response, 200, getSettings(token)), 1500);
        else sendJson(response, 200, getSettings(token));
        return;
    }
    if (rejectMethod(request, response, 'PUT')) return;
    readJson(request, (body) => {
        const parsed = adminSettingsCommandSchema.safeParse(body);
        if (!parsed.success) {
            sendError(response, 400, 'VALIDATION_FAILED', 'settings-validation');
            return;
        }
        const command = parsed.data;
        const key = `${token}:${command.requestId}`;
        const receipt = receipts.get(key);
        if (receipt) {
            sendJson(response, 200, receipt);
            return;
        }
        if (token.includes('stale')) {
            sendError(response, 409, 'CONFLICT', 'settings-stale', 'SETTINGS_CHANGED');
            return;
        }
        const current = getSettings(token);
        const result: IAdminSettingsReceipt = {
            eventId: command.requestId,
            revision: current.revision + 1,
            values: command.values,
            changed: true,
        };
        current.values = command.values;
        current.revision = result.revision;
        receipts.set(key, result);
        if (token.includes('lost')) {
            sendError(response, 503, 'SERVICE_UNAVAILABLE', 'settings-lost');
            return;
        }
        sendJson(response, 200, result);
    });
}
