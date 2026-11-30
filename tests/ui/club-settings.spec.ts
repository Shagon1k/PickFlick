import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

import { expectNoPageOverflow } from './layout';
import { signInMock } from './mock-session';
import { settle } from './settle';
import { canonicalViewports, screenshotViewports } from './viewports';

const CLUB_ID = '10000000-0000-4000-8000-000000000031';
const ROUTE = `/clubs/${CLUB_ID}/settings`;

for (const viewport of [canonicalViewports[0], canonicalViewports[3]]) {
    test(
        `Archived Club keeps history and keyboard reactivation accessible at ${viewport.name}`,
        { tag: '@smoke' },
        async ({ context, page }) => {
            await signInMock(context, `valid-settings-archived-reactivation-${viewport.name}`);
            await open(page, viewport);
            await expect(page.getByText('This Club is archived and read-only.')).toBeVisible();
            await expect(page.getByRole('textbox', { name: 'Club name' })).toBeDisabled();
            await expect(page.getByRole('button', { name: 'Invite members' })).toHaveCount(0);
            const reactivate = page.getByRole('button', { name: 'Reactivate Club' });
            await reactivate.focus();
            await page.keyboard.press('Enter');
            await expect(
                page.getByRole('status').filter({ hasText: 'Club reactivated.' }),
            ).toHaveText('Club reactivated.');
            await expectNoPageOverflow(page);
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

            await signInMock(
                context,
                `valid-settings-archived-member-hub-history-${viewport.name}`,
            );
            await open(page, viewport);
            await expect(page.getByText('This Club is archived and read-only.')).toBeVisible();
            await expect(page.getByRole('button', { name: 'Reactivate Club' })).toHaveCount(0);
            await page.goto(`/clubs/${CLUB_ID}/sessions`, { waitUntil: 'load' });
            await settle(page);
            const history = page.getByRole('region', { name: 'History', exact: true });
            await expect(history.getByText('A completed screening')).toBeVisible();
            await expectNoPageOverflow(page);
        },
    );
}

test(
    'Invitation explanations keep sentence case and escape clipped dialog content',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await signInMock(context, 'valid-settings-admin-tip-alignment');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(ROUTE, { waitUntil: 'load' });
        await settle(page);
        await page.getByRole('button', { name: 'Invite members' }).click();
        const dialog = page.getByRole('dialog', { name: 'Invite to this Club' });
        await expect(dialog.getByRole('button', { name: 'Copy link' })).toBeEnabled();
        await dialog.getByRole('button', { name: 'About single-use links' }).hover();
        const tip = page.getByRole('tooltip');
        await expect(tip).toContainText('Each link admits one person');
        await settle(page);
        const appearance = await tip.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            let hasClipping = false;
            for (let parent = element.parentElement; parent; parent = parent.parentElement) {
                const parentStyle = getComputedStyle(parent);
                const box = parent.getBoundingClientRect();
                if (
                    /(hidden|clip|auto|scroll)/u.test(parentStyle.overflowX) &&
                    (rect.left < box.left || rect.right > box.right)
                )
                    hasClipping = true;
                if (
                    /(hidden|clip|auto|scroll)/u.test(parentStyle.overflowY) &&
                    (rect.top < box.top || rect.bottom > box.bottom)
                )
                    hasClipping = true;
            }
            return {
                hasClipping,
                transform: style.textTransform,
                spacing: style.letterSpacing,
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
            };
        });
        expect(appearance.hasClipping).toBe(false);
        expect(appearance.transform).toBe('none');
        expect(appearance.spacing).toBe('normal');
        expect(appearance.left).toBeGreaterThanOrEqual(0);
        expect(appearance.right).toBeLessThanOrEqual(390);
        expect(appearance.top).toBeGreaterThanOrEqual(0);
        expect(appearance.bottom).toBeLessThanOrEqual(844);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    },
);

async function open(
    page: Page,
    viewport: { height: number; width: number } = canonicalViewports[0],
) {
    await page.setViewportSize(viewport);
    await page.goto(ROUTE, { waitUntil: 'load' });
    await settle(page);
}

test('Club settings redirects an unauthenticated visitor and withholds outsider data', async ({
    context,
    page,
}) => {
    await page.goto(ROUTE);
    await expect(page).toHaveURL(`/login?returnTo=${encodeURIComponent(ROUTE)}`);

    await signInMock(context, 'valid-settings-outsider');
    await page.goto(ROUTE);
    await expect(page.getByRole('heading', { name: 'Club access unavailable' })).toBeVisible();
    await expect(page.getByText('Midnight Society')).toHaveCount(0);
});

test('Admin and Member settings states have no automated accessibility violations', async ({
    context,
    page,
}) => {
    for (const token of ['valid-settings-admin', 'valid-settings-member']) {
        await signInMock(context, token);
        for (const viewport of [canonicalViewports[0], canonicalViewports[3]]) {
            await open(page, viewport);
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        }
    }
});

test('Club settings do not overflow across canonical and bridge widths', async ({
    context,
    page,
}) => {
    await signInMock(context, 'valid-settings-admin-overflow');
    for (const viewport of [
        ...canonicalViewports,
        { height: 900, name: 'bridge-640', width: 640 },
        { height: 900, name: 'bridge-900', width: 900 },
        { height: 900, name: 'bridge-1200', width: 1200 },
    ]) {
        await open(page, viewport);
        await expectNoPageOverflow(page, `${viewport.name} document`);
    }
});

test('Admin can submit settings, change a role, and confirm archive', async ({ context, page }) => {
    await signInMock(context, 'valid-settings-admin-actions');
    await open(page, canonicalViewports[2]);

    await expect(
        page
            .getByRole('navigation', { name: 'Club sections' })
            .getByRole('link', { name: 'Manage Club' }),
    ).toHaveAttribute('aria-current', 'page');
    const clubInfo = page.getByRole('region', { name: 'Club Info' });
    const name = clubInfo.getByRole('textbox', { name: 'Club name' });
    await name.fill('Midnight Society Updated');
    await clubInfo.getByRole('button', { name: 'Save Changes' }).click();
    await expect(clubInfo.getByRole('button', { name: 'Save Changes' })).toHaveAttribute(
        'data-state',
        'success',
    );

    const visibility = page.getByRole('region', { name: 'Settings', exact: true });
    await visibility.getByRole('tab', { name: 'After Session', exact: true }).click();
    await visibility
        .getByRole('checkbox', { name: 'Show individual ratings', exact: true })
        .uncheck();
    await visibility.getByRole('button', { name: 'Save Changes' }).click();
    await expect(visibility.getByRole('button', { name: 'Save Changes' })).toHaveAttribute(
        'data-state',
        'success',
    );

    await page.getByRole('button', { name: 'Manage Moderators' }).click();
    const moderators = page.getByRole('dialog', { name: 'Manage Moderators' });
    const save = moderators.getByRole('button', { name: 'Save changes' });
    await expect(save).toBeDisabled();
    await moderators.getByRole('button', { name: 'Promote Morgan Member' }).click();
    await expect(
        moderators
            .getByRole('group', { name: 'Moderators' })
            .getByRole('button', { name: 'Remove Morgan Member' }),
    ).toBeVisible();
    await save.click();
    await expect(save).toHaveAttribute('data-state', 'success');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'Archive Club' }).click();
    const dialog = page.getByRole('dialog', { name: 'Archive this Club?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Type ARCHIVE to confirm' }).fill('ARCHIVE');
    await dialog.getByRole('button', { name: 'Confirm archive club' }).click();
    await expect(dialog.getByText('Club archived.')).toBeVisible();
});

test('avatar replacements refresh the image and removal keeps the latest status', async ({
    context,
    page,
}) => {
    await signInMock(context, 'valid-settings-admin-avatar-actions');
    await open(page, canonicalViewports[2]);

    const avatarInput = page.getByLabel('Club avatar', { exact: true });
    const upload = async () => {
        const avatarResponse = page.waitForResponse(
            (response) => new URL(response.url()).pathname === `/api/clubs/${CLUB_ID}/avatar`,
        );
        await avatarInput.setInputFiles({
            name: 'avatar.png',
            mimeType: 'image/png',
            buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        });
        await page
            .getByRole('region', { name: 'Club Info' })
            .getByRole('button', { name: 'Save Changes' })
            .click();
        await expect(
            page
                .getByRole('region', { name: 'Club Info' })
                .getByRole('button', { name: 'Save Changes' }),
        ).toHaveAttribute('data-state', 'success');
        return avatarResponse;
    };

    const firstAvatarResponse = await upload();
    expect(firstAvatarResponse.status()).toBe(200);
    expect(firstAvatarResponse.headers()['content-type']).toBe('image/png');
    const avatar = page.getByRole('img', { name: 'Midnight Society avatar' });
    await expect(avatar).toHaveAttribute('src', /\?v=avatar-1$/u);
    await expect
        .poll(() =>
            avatar.evaluate((image) => ({
                complete: (image as HTMLImageElement).complete,
                naturalHeight: (image as HTMLImageElement).naturalHeight,
                naturalWidth: (image as HTMLImageElement).naturalWidth,
            })),
        )
        .toEqual({ complete: true, naturalHeight: 1, naturalWidth: 1 });

    const secondAvatarResponse = await upload();
    expect(secondAvatarResponse.status()).toBe(200);
    await expect(avatar).toHaveAttribute('src', /\?v=avatar-2$/u);
    await expect
        .poll(() => avatar.evaluate((image) => (image as HTMLImageElement).naturalWidth))
        .toBe(1);

    await page.getByRole('button', { name: 'Remove avatar' }).click();
    await expect(page.getByText('Club avatar removed.')).toBeVisible();
    await expect(avatar).toHaveCount(0);
});

for (const state of ['admin-over-limit', 'adminless']) {
    test(`Club ${state} manager can inspect and revoke invitations while creation is paused`, async ({
        context,
        page,
    }) => {
        for (const viewport of [canonicalViewports[0], canonicalViewports[3]]) {
            await signInMock(
                context,
                `valid-settings-${state}-restricted-invitations-${viewport.name}`,
            );
            await open(page, viewport);
            await page.getByRole('button', { name: 'Invite members' }).click();
            const card = page.getByRole('dialog', { name: 'Invite to this Club' });
            await expect(card.getByRole('button', { name: 'New link' })).toHaveCount(0);
            // Opening the dialog loads the recent invitations under one folded row.
            await card.getByText(/^Recent links/u).click();
            await expect(card.getByText('pending · expires 2026-10-10')).toBeVisible();
            // Mantine fades dialogs in; axe would measure contrast through the partial opacity.
            await expect(card).toHaveCSS('opacity', '1');
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
            await expectNoPageOverflow(page);
            await card.getByRole('button', { name: 'Revoke invitation' }).focus();
            await page.keyboard.press('Enter');
            await expect(card.getByRole('status')).toHaveText('Invitation revoked.');
            await expect(card.getByText('revoked · expires 2026-10-10')).toBeVisible();
            await expect(card.getByRole('button', { name: 'Revoke invitation' })).toHaveCount(0);
            await page.keyboard.press('Escape');
        }
    });
}

for (const restriction of ['', '-free-choice']) {
    test(`Manage Club runs the active Session through the gear-menu dialogs${restriction}`, async ({
        context,
        page,
    }) => {
        await signInMock(context, `valid-settings-nomination-operator${restriction}`);
        await open(page, canonicalViewports[3]);
        const card = page.getByRole('region', { name: 'Active Session', exact: true });
        await card.getByRole('button', { name: 'Start next phase: Watching' }).click();
        const close = page.getByRole('dialog', { name: 'Close nominations early' });
        await close.getByRole('textbox').fill('CLOSE');
        await close.getByRole('button', { name: 'Confirm close' }).click();
        await expect(close).toBeHidden();

        await card.getByRole('button', { name: 'Cancel Session' }).click();
        const cancel = page.getByRole('dialog', { name: 'Cancel Session' });
        await expect(cancel.getByRole('button', { name: 'Confirm cancellation' })).toBeDisabled();
        await page.keyboard.press('Escape');
        await expect(cancel).toBeHidden();
        await expect(card.getByRole('button', { name: 'Cancel Session' })).toBeFocused();
    });
}

for (const role of ['admin', 'moderator']) {
    for (const viewport of [canonicalViewports[0], canonicalViewports[3]]) {
        test(
            `Deselected Free Club keeps existing Session controls for ${role} at ${viewport.name}`,
            { tag: '@smoke' },
            async ({ context, page }) => {
                await signInMock(
                    context,
                    `valid-rating-settings-session-roster-operator-accepted-free-choice-${role}-${viewport.name}`,
                );
                await open(page, viewport);
                const card = page.getByRole('region', { name: 'Active Session', exact: true });
                await card.getByRole('button', { name: 'Cancel Session' }).click();
                await expect(page.getByRole('dialog', { name: 'Cancel Session' })).toBeVisible();
                await page.keyboard.press('Escape');
                await card.getByRole('button', { name: 'Kick participant' }).click();
                const kick = page.getByRole('dialog', { name: 'Kick participants', exact: true });
                await expect(
                    kick.getByRole('button', { name: 'Remove Jordan Member' }),
                ).toBeEnabled();
                await page.keyboard.press('Escape');
                await page.getByRole('button', { name: 'Finish Session', exact: true }).click();
                const close = page.getByRole('dialog', { name: 'Close Rating early' });
                await expect(close).toBeVisible();
                await expect(close).toHaveCSS('opacity', '1');
                expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
                await page.keyboard.press('Escape');
                await expectNoPageOverflow(page);
                await page.getByRole('button', { name: 'Invite members', exact: true }).click();
                const invite = page.getByRole('dialog', { name: 'Invite to this Club' });
                await expect(invite.getByRole('button', { name: 'New link' })).toHaveCount(0);
                await expect(invite.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
            },
        );
    }
}

test(
    'Manage Club keeps Open Session when the existing Session denies management',
    { tag: '@smoke' },
    async ({ context, page }) => {
        await signInMock(context, 'valid-settings-nomination-readonly-over-limit-admin');
        await open(page);
        const card = page.getByRole('region', { name: 'Active Session', exact: true });
        await expect(card.getByRole('link', { name: 'Open Session', exact: true })).toBeVisible();
        await expect(card.getByRole('button', { name: 'Cancel Session' })).toHaveCount(0);
        await expect(card.getByRole('button', { name: 'Kick participant' })).toHaveCount(0);
    },
);

test('Member sees read-only controls and can confirm leaving', async ({ context, page }) => {
    await signInMock(context, 'valid-settings-member-actions');
    await open(page);
    await expect(page.getByRole('textbox', { name: 'Club name' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Save Changes' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Manage Moderators' })).toHaveCount(0);
    await expect(page.getByLabel('Club avatar', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Invite members' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Leave Club' }).click();
    const dialog = page.getByRole('dialog', { name: 'Leave this Club?' });
    const confirmation = dialog.getByRole('textbox', { name: 'Type LEAVE to confirm' });
    await confirmation.fill('LEAV');
    await confirmation.press('Enter');
    await expect(dialog).toBeVisible();
    await confirmation.fill('LEAVE');
    await confirmation.press('Enter');
    await expect(page).toHaveURL(/\/app$/u);
});

for (const viewport of screenshotViewports) {
    test(
        `Club invitation ticket and Moderators match ${viewport.name}`,
        { tag: '@visual' },
        async ({ context, page }) => {
            await signInMock(context, `valid-settings-admin-dialogs-${viewport.name}`);
            await open(page, viewport);
            await page.getByRole('button', { name: 'Invite members' }).click();
            await expect(
                page.getByRole('button', { name: 'Copy link', exact: true }),
            ).toBeEnabled();
            await page.mouse.move(0, 0);
            await settle(page);
            await expect(page).toHaveScreenshot(`club-invite-ticket-${viewport.name}.png`);
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toHaveCount(0);
            await settle(page);
            await page.getByRole('button', { name: 'Manage Moderators' }).click();
            await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1');
            await settle(page);
            await page.mouse.move(0, 0);
            await expect(page).toHaveScreenshot(`club-moderators-${viewport.name}.png`);
        },
    );

    test(
        `Club Admin settings match the ${viewport.name} source-comparison capture`,
        { tag: '@visual' },
        async ({ context, page }) => {
            await signInMock(context, `valid-settings-admin-${viewport.name}`);
            await open(page, viewport);
            await expect(page).toHaveScreenshot(`club-settings-admin-${viewport.name}.png`, {
                fullPage: true,
            });
        },
    );
}

for (const viewport of [canonicalViewports[0], canonicalViewports[3]]) {
    test(
        `Club Member settings match the ${viewport.name} source-comparison capture`,
        { tag: '@visual' },
        async ({ context, page }) => {
            await signInMock(context, `valid-settings-member-${viewport.name}`);
            await open(page, viewport);
            await expect(page).toHaveScreenshot(`club-settings-member-${viewport.name}.png`, {
                fullPage: true,
            });
        },
    );

    test(
        `Archived Club settings match the ${viewport.name} source-comparison capture`,
        { tag: '@visual' },
        async ({ context, page }) => {
            await signInMock(context, `valid-settings-archived-${viewport.name}`);
            await open(page, viewport);
            await expect(page.getByRole('button', { name: 'Reactivate Club' })).toBeVisible();
            await expect(page.getByRole('button', { name: 'Invite members' })).toHaveCount(0);
            await page.getByRole('button', { name: 'Delete Club' }).click();
            await expect(
                page
                    .getByRole('dialog', { name: 'Delete this Club?' })
                    .getByRole('textbox', { name: 'Type Midnight Society to confirm' }),
            ).toBeVisible();
            await page.getByRole('button', { name: 'Cancel' }).click();
            // The pointer would otherwise rest on the Call Sheet and capture its hover state.
            await page.mouse.move(0, 0);
            await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
            await settle(page);
            await expect(page).toHaveScreenshot(`club-settings-archived-${viewport.name}.png`, {
                fullPage: true,
            });
        },
    );
}

test('Delete Club is offered only while the Club has no Sessions', async ({ context, page }) => {
    await signInMock(context, 'valid-settings-history');
    await open(page, { width: 1440, height: 900 });
    await expect(page.getByRole('button', { name: 'Archive Club' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Delete Club' })).toBeDisabled();
});
