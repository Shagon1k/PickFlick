'use server';

import { adminUserStatusSchema, HTTP_STATUS } from '@pickflick/contracts';

import { setAdminUserStatus } from '#api/admin.server';
import { getFailureMessage } from '#lib/action-failure';

export async function changeUserStatus(userId: string, input: unknown) {
    const parsed = adminUserStatusSchema.safeParse(input);
    if (!parsed.success)
        return { ok: false as const, message: 'Check the confirmation and try again.' };
    try {
        const result = await setAdminUserStatus(userId, parsed.data);
        return { ok: true as const, result };
    } catch (error) {
        return {
            ok: false as const,
            message: getFailureMessage(error, {
                request: 'Admin User status',
                reasons: {
                    CONFIRMATION_MISMATCH:
                        'The name has changed or does not match. Refresh Users and confirm the current name.',
                    REQUEST_REUSED:
                        'This request was used for a different action. Refresh Users before trying again.',
                },
                statuses: [
                    [
                        [HTTP_STATUS.UNAUTHORIZED, HTTP_STATUS.FORBIDDEN],
                        'Your App Admin access is no longer available. Refresh the page to continue.',
                    ],
                    [
                        [HTTP_STATUS.NOT_FOUND],
                        'This account is no longer available. Refresh Users.',
                    ],
                ],
                fallback:
                    'The outcome could not be confirmed. Retry this confirmation safely, or refresh Users to check the current status.',
            }),
        };
    }
}
