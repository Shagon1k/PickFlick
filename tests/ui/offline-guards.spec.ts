import { expect, type Page, test } from '@playwright/test';

import { signInMock } from './mock-session';
import { settle } from './settle';

const CLUB_ID = '10000000-0000-4000-8000-000000000031';
const SETTINGS = `/clubs/${CLUB_ID}/settings`;

function watchSubmissions(page: Page, marker: string) {
    const submissions: string[] = [];
    const actions = new Set<string>();
    page.on('request', (request) => {
        const action = request.headers()['next-action'];
        if (
            request.method() === 'POST' &&
            (request.postData()?.includes(marker) || (action && actions.has(action)))
        ) {
            if (action) actions.add(action);
            submissions.push(new URL(request.url()).pathname);
        }
    });
    return submissions;
}

async function reconnect(page: Page) {
    await page.context().setOffline(false);
    // Let online handlers and their read refreshes finish before checking for replay.
    await settle(page);
}

test(
    'Club Info retains text and avatar offline and after a falsely-online failure',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-settings-admin-offline-info');
        await page.goto(SETTINGS);
        const info = page.getByRole('region', { name: 'Club Info' });
        const name = info.getByRole('textbox', { name: 'Club name' });
        await expect(info.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
        await name.fill('Offline draft Club');
        await info.getByRole('textbox', { name: 'Description' }).fill('Keep this draft.');
        await page.getByLabel('Club avatar', { exact: true }).setInputFiles({
            name: 'avatar.png',
            mimeType: 'image/png',
            buffer: Buffer.from([137, 80, 78, 71]),
        });
        const submissions = watchSubmissions(page, 'Offline draft Club');
        await context.setOffline(true);
        await info.getByRole('button', { name: 'Save Changes' }).click();
        await expect(info.getByRole('status').filter({ hasText: /offline/u })).toBeVisible();
        await expect(name).toHaveValue('Offline draft Club');
        await expect(info.getByRole('textbox', { name: 'Description' })).toHaveValue(
            'Keep this draft.',
        );
        await expect(info.getByText('New image chosen. Save Changes to upload it.')).toBeVisible();
        expect(submissions).toEqual([]);
        await reconnect(page);
        expect(submissions).toEqual([]);
        await expect(name).toHaveValue('Offline draft Club');
        await page.route('**/clubs/**', async (route) => {
            if (route.request().method() === 'POST') await route.abort('connectionfailed');
            else await route.continue();
        });
        await info.getByRole('button', { name: 'Save Changes' }).click();
        await expect(
            info.getByRole('status').filter({ hasText: /could not reach PickFlick/u }),
        ).toBeVisible();
        await expect(name).toHaveValue('Offline draft Club');
        await expect(info.getByText('New image chosen. Save Changes to upload it.')).toBeVisible();
        expect(submissions).toHaveLength(1);
        await page.unroute('**/clubs/**');
        await info.getByRole('button', { name: 'Save Changes' }).click();
        await expect(info.getByRole('button', { name: 'Save Changes' })).toHaveAttribute(
            'data-state',
            'success',
        );
        expect(submissions).toHaveLength(2);
    },
);

test(
    'visibility and moderator drafts require a deliberate retry after reconnect',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-settings-admin-offline-rules');
        await page.goto(SETTINGS);
        const settings = page.getByRole('region', { name: 'Settings', exact: true });
        const checkbox = settings.getByRole('checkbox', {
            name: 'Show individual ratings',
            exact: true,
        });
        await checkbox.uncheck();
        const submissions = watchSubmissions(page, 'selectionScaleMax');
        await context.setOffline(true);
        await settings.getByRole('button', { name: 'Save Changes' }).click();
        await expect(settings.getByRole('status').filter({ hasText: /offline/u })).toBeVisible();
        await expect(checkbox).not.toBeChecked();
        await reconnect(page);
        expect(submissions).toEqual([]);
        await settings.getByRole('button', { name: 'Save Changes' }).click();
        await expect(settings.getByRole('button', { name: 'Save Changes' })).toHaveAttribute(
            'data-state',
            'success',
        );
        expect(submissions).toHaveLength(1);
        await page.getByRole('button', { name: 'Manage Moderators' }).click();
        const dialog = page.getByRole('dialog', { name: 'Manage Moderators' });
        await dialog.getByRole('button', { name: 'Promote Morgan Member' }).click();
        const roles = watchSubmissions(page, 'role:');
        await context.setOffline(true);
        await dialog.getByRole('button', { name: 'Save changes' }).click();
        await expect(dialog.getByRole('status').filter({ hasText: /offline/u })).toBeVisible();
        await expect(dialog.getByRole('button', { name: 'Remove Morgan Member' })).toBeVisible();
        await reconnect(page);
        expect(roles).toEqual([]);
        await dialog.getByRole('button', { name: 'Save changes' }).click();
        await expect(dialog.getByRole('button', { name: 'Save changes' })).toHaveAttribute(
            'data-state',
            'success',
        );
        expect(roles).toHaveLength(1);
    },
);

test(
    'archive and member removal keep confirmation without sending offline',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-settings-admin-offline-archive');
        await page.goto(SETTINGS);
        await page.getByRole('button', { name: 'Archive Club' }).click();
        const archive = page.getByRole('dialog', { name: 'Archive this Club?' });
        await archive.getByRole('textbox').fill('ARCHIVE');
        const archives = watchSubmissions(page, 'ARCHIVE');
        await context.setOffline(true);
        await archive.getByRole('button', { name: 'Confirm archive club' }).click();
        await expect(archive.getByRole('status')).toContainText('offline');
        await expect(archive.getByRole('textbox')).toHaveValue('ARCHIVE');
        await reconnect(page);
        expect(archives).toEqual([]);
        await page.keyboard.press('Escape');
        await page.goto(`/clubs/${CLUB_ID}/members`);
        await page.getByRole('button', { name: 'Remove Morgan Member' }).click();
        const removal = page.getByRole('dialog', { name: 'Remove this member?' });
        await removal.getByRole('textbox').fill('REMOVE');
        const removals = watchSubmissions(page, 'REMOVE');
        await context.setOffline(true);
        await removal.getByRole('button', { name: 'Confirm removal' }).click();
        await expect(removal.getByRole('status')).toContainText('offline');
        await reconnect(page);
        expect(removals).toEqual([]);
        await expect(removal.getByRole('textbox')).toHaveValue('REMOVE');
        await removal.getByRole('button', { name: 'Confirm removal' }).click();
        await expect(removal).toHaveCount(0);
        expect(removals).toHaveLength(1);
    },
);

test(
    'invitation creation and revocation reject offline requests',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-settings-admin-offline-invites');
        await page.goto(SETTINGS);
        await settle(page);
        await context.setOffline(true);
        await page.getByRole('button', { name: 'Invite members' }).click();
        const dialog = page.getByRole('dialog', { name: 'Invite to this Club' });
        await expect(dialog.getByText(/offline/u)).toBeVisible();
        await expect(dialog.getByLabel('Invitation link')).toHaveCount(0);
        await reconnect(page);
        await expect(dialog.getByLabel('Invitation link')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Invite members' }).click();
        await expect(dialog.getByLabel('Invitation link')).toHaveValue(/\/invite\/club\//u);
        await context.setOffline(true);
        await dialog.getByText(/^Recent links/u).click();
        await dialog.getByRole('button', { name: 'Revoke current link' }).click();
        await expect(dialog.getByText(/offline/u)).toBeVisible();
        await reconnect(page);
        await expect(dialog.getByRole('button', { name: 'Revoke current link' })).toBeEnabled();
    },
);

test(
    'sign-in, shell sign-out and Club switching explain offline taps',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await page.goto('/login');
        await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeEnabled();
        const authRequests = watchSubmissions(page, 'google');
        await context.setOffline(true);
        await page.getByRole('button', { name: 'Continue with Google' }).click();
        await expect(page.getByRole('main').getByRole('status')).toContainText('offline');
        await reconnect(page);
        expect(authRequests).toEqual([]);
        await signInMock(context, 'valid-hub-offline-switch');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/clubs/${CLUB_ID}`);
        await settle(page);
        const switches = watchSubmissions(page, 'clubId');
        await context.setOffline(true);
        await page.getByRole('button', { name: 'Next Club' }).click();
        await expect(
            page.getByRole('region', { name: 'Switch Club' }).getByRole('status'),
        ).toContainText('offline');
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await expect(page.getByRole('alert').filter({ hasText: /offline/u })).toBeVisible();
        await reconnect(page);
        expect(switches).toEqual([]);
        await expect(page).toHaveURL(new RegExp(`/clubs/${CLUB_ID}$`, 'u'));
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Next Club' }).click();
        await expect(
            page.getByRole('heading', { name: 'Second Screening Room', exact: true }),
        ).toBeVisible();
        expect(switches).toHaveLength(1);
    },
);

test(
    'pending invitation responses remain unsent across reconnect',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-pending-offline-response');
        await page.goto('/app');
        await page.getByRole('button', { name: 'Open pending invites' }).click();
        const dialog = page.getByRole('dialog', { name: 'Pending invites' });
        await expect(dialog.getByRole('heading', { name: 'Saturday Matinee Club' })).toBeVisible();
        const responses = watchSubmissions(page, 'decline');
        await context.setOffline(true);
        await dialog.getByRole('button', { name: 'Decline' }).click();
        await expect(dialog.getByText(/offline/u)).toBeVisible();
        await reconnect(page);
        expect(responses).toEqual([]);
        await expect(dialog.getByRole('heading', { name: 'Saturday Matinee Club' })).toBeVisible();
        await dialog.getByRole('button', { name: 'Decline' }).click();
        await expect(dialog.getByRole('status')).toContainText('Invitation declined');
        expect(responses).toHaveLength(1);
    },
);
