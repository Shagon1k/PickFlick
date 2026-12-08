import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { expectNoPageOverflow } from './layout';
import { signInMock } from './mock-session';
import { settle } from './settle';
import { screenshotViewports } from './viewports';

for (const viewport of screenshotViewports) {
    for (const plan of ['free', 'pro']) {
        test(
            `Saved Club member limits on ${plan} at ${viewport.name}`,
            { tag: '@smoke' },
            async ({ page, context }) => {
                await page.setViewportSize(viewport);
                await signInMock(
                    context,
                    `valid-billing-${plan}-choice-custom-limits-${viewport.name}`,
                );
                await page.goto('/settings?tab=subscription', { waitUntil: 'load' });
                const usage = page.getByRole('region', { name: 'Usage', exact: true });
                await expect(
                    usage.getByRole('progressbar', { name: 'Members in Friday Night Film Club' }),
                ).toHaveAttribute('max', plan === 'pro' ? '16' : '10');
                await expect(
                    usage.getByRole('progressbar', { name: 'Members in Sunday Cinema' }),
                ).toHaveAttribute('max', plan === 'pro' ? '16' : '6');
                const current = page.getByRole('region', { name: 'Current plan', exact: true });
                await expect(current).toContainText(
                    plan === 'pro'
                        ? 'up to 16 members per Club'
                        : 'member limits saved per Club (see Usage)',
                );
                const choice = page.getByRole('region', { name: 'Your Club on Free' });
                await choice.getByRole('combobox', { name: 'Club to use on Free' }).click();
                await page.getByRole('option', { name: 'Friday Night Film Club' }).click();
                await expect(choice).toContainText('Friday Night Film Club allows 10 members.');
                await expect(choice).toContainText('above 10, remove members');
                await choice.getByRole('button', { name: 'Save Club choice' }).click();
                await expect(choice.getByRole('status')).toHaveText(
                    'Saved Club: Friday Night Film Club.',
                );
                await page.reload();
                await expect(choice).toContainText('Friday Night Film Club allows 10 members.');
                await choice.getByRole('combobox', { name: 'Club to use on Free' }).click();
                await page.getByRole('option', { name: 'Sunday Cinema' }).click();
                await expect(choice).toContainText('Sunday Cinema allows 6 members.');
                await expect(choice).toContainText('above 6, remove members');
                await expect(choice).not.toContainText('eight');
                await settle(page);
                await expectNoPageOverflow(page);
                expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
            },
        );
    }

    test(`Free Club choice at ${viewport.name}`, { tag: '@smoke' }, async ({ page, context }) => {
        await page.setViewportSize(viewport);
        await signInMock(context, `valid-billing-free-choice-${viewport.name}`);
        await page.goto('/settings?tab=subscription', { waitUntil: 'load' });
        const choice = page.getByRole('region', { name: 'Your Club on Free' });
        await expect(choice.getByText(/Choose a Club to enable new work/)).toBeVisible();
        await settle(page);
        await expectNoPageOverflow(page);
        const select = choice.getByRole('combobox', { name: 'Club to use on Free' });
        await select.focus();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await choice.getByRole('button', { name: 'Save Club choice' }).click();
        await expect(choice.getByRole('status')).toHaveText('Saved Club: Friday Night Film Club.');
        await select.click();
        await page.getByRole('option', { name: 'Sunday Cinema' }).click();
        await context.setOffline(true);
        await choice.getByRole('button', { name: 'Save Club choice' }).click();
        await expect(choice.getByText(/offline|connection/i)).toBeVisible();
        await context.setOffline(false);
        await choice.getByRole('button', { name: 'Save Club choice' }).click();
        await expect(choice.getByRole('status')).toHaveText('Saved Club: Sunday Cinema.');
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    });

    test(
        `Cancellation confirmation keyboard and recovery at ${viewport.name}`,
        { tag: '@smoke' },
        async ({ page, context }) => {
            await page.setViewportSize(viewport);
            await signInMock(context, `valid-billing-pro-confirm-${viewport.name}`);
            await page.goto('/settings?tab=subscription');
            const trigger = page.getByRole('button', { name: 'Cancel at period end', exact: true });
            await trigger.click();
            const dialog = page.getByRole('dialog', { name: 'Cancel at period end' });
            await expect(dialog).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(dialog).toHaveCount(0);
            await expect(trigger).toBeFocused();
            await page.keyboard.press('Enter');
            const input = dialog.getByRole('textbox', { name: 'Type CONFIRM to confirm' });
            await input.fill('CONFIRM');
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
            await context.setOffline(true);
            await input.press('Enter');
            await expect(dialog.getByText(/offline|connection/i)).toBeVisible();
            await context.setOffline(false);
            await input.press('Enter');
            await expect(dialog).toHaveCount(0);
            await expect(page.getByText('Cancellation scheduled for Dec 25, 2026.')).toBeVisible();
            await page.getByRole('button', { name: 'Resume subscription', exact: true }).click();
            const resume = page.getByRole('dialog', { name: 'Resume subscription' });
            await resume.getByRole('textbox', { name: 'Type CONFIRM to confirm' }).fill('CONFIRM');
            await resume.getByRole('button', { name: 'Resume subscription', exact: true }).click();
            await expect(resume).toHaveCount(0);
            await expect(trigger).toBeVisible();
        },
    );

    test(
        `Subscription composition and keyboard at ${viewport.name}`,
        { tag: '@smoke' },
        async ({ page, context }) => {
            await page.setViewportSize(viewport);
            await signInMock(context, `valid-billing-free-layout-${viewport.name}`);
            await page.goto('/settings?tab=subscription', { waitUntil: 'load' });
            await expect(page.getByRole('heading', { name: 'Current plan' })).toBeVisible();
            await settle(page);
            await expect(page.getByText('No billing history', { exact: true })).toBeVisible();
            await expectNoPageOverflow(page);
            const upgrade = page.getByRole('button', { name: 'Upgrade to Pro', exact: true });
            await upgrade.focus();
            await expect(upgrade).toBeFocused();
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
            await page
                .getByRole('progressbar', { name: 'Administered Clubs' })
                .scrollIntoViewIfNeeded();
            await expect(
                page.getByRole('progressbar', { name: 'Administered Clubs' }),
            ).toHaveAttribute('value', '1');
        },
    );

    for (const plan of ['free', 'pro', 'choice']) {
        test(
            `Subscription ${plan} at ${viewport.name}`,
            { tag: '@visual' },
            async ({ page, context }) => {
                await page.setViewportSize(viewport);
                await signInMock(context, `valid-billing-${plan}-visual-${viewport.name}`);
                await page.goto('/settings?tab=subscription', { waitUntil: 'load' });
                await expect(page.getByRole('heading', { name: 'Current plan' })).toBeVisible();
                await expect(page.getByText(/Loading billing history/)).toHaveCount(0);
                await settle(page);
                await expect(page).toHaveScreenshot(`subscription-${plan}-${viewport.name}.png`, {
                    fullPage: true,
                });
            },
        );
    }
}

test(
    'Forged and replayed returns never claim Pro; checkout handoff stays pending',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-billing-free-return');
        await page.goto('/settings?tab=subscription&checkout=returned&session_id=foreign&plan=PRO');
        await expect(page.getByText(/Payment confirmation pending/)).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Free Active' })).toBeVisible();
        await page.getByRole('button', { name: 'Refresh subscription status' }).click();
        await expect(page.getByRole('heading', { name: 'Free Active' })).toBeVisible();
        await page.getByRole('button', { name: 'Upgrade to Pro', exact: true }).click();
        await expect(page).toHaveURL(/checkout=returned/);
        await expect(page.getByText(/Payment confirmation pending/)).toBeVisible();
    },
);

test(
    'Provider outage, disabled billing and recovery stay explicit',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-billing-retry-status');
        await page.goto('/settings?tab=subscription');
        await expect(page.getByRole('region', { name: 'Subscription unavailable' })).toBeVisible();
        await page.getByRole('button', { name: 'Refresh subscription status' }).click();
        await expect(page.getByRole('heading', { name: 'Current plan' })).toBeVisible();
        await signInMock(context, 'valid-billing-disabled');
        await page.goto('/pricing');
        await expect(
            page.getByRole('button', { name: 'Upgrade to Pro', exact: true }),
        ).toBeDisabled();
        await page.goto('/settings?tab=subscription');
        await expect(
            page.getByRole('button', { name: 'Upgrade to Pro', exact: true }),
        ).toBeDisabled();
    },
);

for (const failure of ['timeout', 'disabled']) {
    test(
        `Free Club choice survives a billing ${failure}`,
        { tag: '@smoke' },
        async ({ page, context }) => {
            await signInMock(context, `valid-billing-choice-outage-${failure}`);
            await page.goto('/settings?tab=subscription');
            const unavailable = page.getByRole('region', { name: 'Subscription unavailable' });
            const choice = page.getByRole('region', { name: 'Your Club on Free' });
            await expect(unavailable).toBeVisible();
            await choice.getByRole('combobox', { name: 'Club to use on Free' }).click();
            await page.getByRole('option', { name: 'Sunday Cinema' }).click();
            await choice.getByRole('button', { name: 'Save Club choice' }).click();
            await expect(choice.getByRole('status')).toHaveText('Saved Club: Sunday Cinema.');
            await page.reload();
            await expect(unavailable).toBeVisible();
            await expect(choice.getByRole('status')).toHaveText('Saved Club: Sunday Cinema.');
            expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
        },
    );
}

test(
    'Paid plan shows period-end cancellation, invoices and provider failures',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-billing-pro-cancelled');
        await page.goto('/settings?tab=subscription');
        await expect(page.getByText('Cancellation scheduled for Dec 25, 2026.')).toBeVisible();
        await expect(page.getByRole('link', { name: 'Pro monthly invoice' })).toHaveAttribute(
            'href',
            'https://invoice.stripe.com/test-fixture',
        );
        await page.getByRole('button', { name: 'Load more invoices' }).click();
        await expect(page.getByRole('link', { name: 'Pro monthly invoice' })).toHaveCount(2);
        await signInMock(context, 'valid-billing-pro-billing-failure');
        await page.goto('/settings?tab=subscription');
        await expect(page.getByText('Billing history unavailable', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Open billing portal' }).click();
        await expect(page.getByText(/Billing is unavailable/).first()).toBeVisible();
    },
);

test(
    'Successful status refresh replaces exhausted invoice history after payment',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-billing-pending-refresh');
        await page.goto('/settings?tab=subscription');
        const history = page.getByRole('region', { name: 'Billing history', exact: true });
        await expect(page.getByRole('heading', { name: 'Free Payment pending' })).toBeVisible();
        await expect(history.getByRole('cell', { name: 'open', exact: true })).toHaveCount(1);
        await page.getByRole('button', { name: 'Load more invoices' }).click();
        await expect(history.getByRole('cell', { name: 'open', exact: true })).toHaveCount(2);
        await expect(page.getByRole('button', { name: 'Load more invoices' })).toHaveCount(0);

        await signInMock(context, 'valid-billing-pro-refresh');
        await page.getByRole('button', { name: 'Refresh subscription status' }).click();
        await expect(page.getByRole('heading', { name: 'Pro Active' })).toBeVisible();
        await expect(history.getByRole('cell', { name: 'paid', exact: true })).toHaveCount(1);
        await expect(history.getByRole('cell', { name: 'open', exact: true })).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Load more invoices' })).toBeVisible();
    },
);

test(
    'Pricing sends signed-in users to checkout and preserves offline feedback',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-billing-pricing');
        await page.goto('/pricing');
        await expect(
            page.getByText('Plus applicable tax at checkout. Purchases are sold through Link.'),
        ).toBeVisible();
        await context.setOffline(true);
        await page.getByRole('button', { name: 'Upgrade to Pro', exact: true }).click();
        await expect(
            page
                .getByRole('main')
                .getByRole('status')
                .filter({ hasText: /offline|connection/i }),
        ).toBeVisible();
        await context.setOffline(false);
        await page.getByRole('button', { name: 'Upgrade to Pro', exact: true }).click();
        await expect(page).toHaveURL(/tab=subscription&checkout=returned/);
    },
);

test(
    'Anonymous Pricing enters sign-in before checkout',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'anonymous-billing-enabled');
        await page.goto('/pricing');
        const upgrade = page.getByRole('link', { name: 'Upgrade to Pro', exact: true });
        await expect(upgrade).toHaveAttribute(
            'href',
            '/login?returnTo=%2Fsettings%3Ftab%3Dsubscription',
        );
        await upgrade.click();
        await expect(page).toHaveURL(/\/login\?returnTo=%2Fsettings%3Ftab%3Dsubscription/u);
    },
);
