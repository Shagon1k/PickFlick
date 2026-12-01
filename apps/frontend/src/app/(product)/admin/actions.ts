'use server';

import { adminClubOperationSchema, adminUserStatusSchema, HTTP_STATUS } from '@pickflick/contracts';

import { getAdminTransferTargets, operateAdminClub, setAdminUserStatus } from '#api/admin.server';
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

export async function loadTransferTargets(clubId: string) {
    try {
        return { ok: true as const, items: await getAdminTransferTargets(clubId) };
    } catch (error) {
        return {
            ok: false as const,
            message: getFailureMessage(error, {
                request: 'Transfer targets',
                fallback:
                    'Transfer targets could not be loaded. Close and reopen the dialog to retry.',
            }),
        };
    }
}

export async function changeAdminClub(clubId: string, input: unknown) {
    const parsed = adminClubOperationSchema.safeParse(input);
    if (!parsed.success)
        return {
            ok: false as const,
            message: 'Choose a current member and check the confirmation.',
        };
    try {
        return { ok: true as const, result: await operateAdminClub(clubId, parsed.data) };
    } catch (error) {
        return {
            ok: false as const,
            message: getFailureMessage(error, {
                request: 'Admin Club operation',
                reasons: {
                    CONFIRMATION_MISMATCH:
                        'The Club name has changed or does not match. Refresh Clubs and confirm its current name.',
                    TRANSFER_TARGET_INELIGIBLE:
                        'This member is no longer eligible. Close and reopen the dialog to reload current members.',
                    ADMIN_CLUB_LIMIT_REACHED:
                        'The new Admin has reached their active Club limit. Archive a Club before transferring.',
                    SESSION_HISTORY:
                        'This Club has Session history and cannot be deleted. Archive it to preserve shared history.',
                    REQUEST_REUSED:
                        'This request was used for another operation. Refresh Clubs before trying again.',
                },
                statuses: [
                    [
                        [HTTP_STATUS.UNAUTHORIZED, HTTP_STATUS.FORBIDDEN],
                        'Your App Admin access is no longer available. Refresh the page to continue.',
                    ],
                    [[HTTP_STATUS.NOT_FOUND], 'This Club is no longer available. Refresh Clubs.'],
                ],
                fallback:
                    'The outcome could not be confirmed. Retry this confirmation safely, or refresh Clubs to check the current state.',
            }),
        };
    }
}
