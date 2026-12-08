import { expect, test } from '@playwright/test';

import { signInMock } from './mock-session';
import { settle } from './settle';

test(
    'film metadata updates its divider when text metrics change inside a fixed box',
    { tag: '@smoke' },
    async ({ page, context }) => {
        await signInMock(context, 'valid-selection-outcome-visible-meta-metrics');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/sessions/30000000-0000-4000-8000-000000000045', { waitUntil: 'load' });
        await settle(page);
        const rule = page.locator('[data-rule]');
        const meta = rule.locator('..');
        await meta.evaluate((node) => {
            node.style.width = '220px';
            node.style.height = '100px';
            const genres = node.lastElementChild;
            if (genres instanceof HTMLElement) genres.style.fontSize = '10px';
        });
        await expect(rule).toBeVisible();
        await meta.locator(':scope > :last-child').evaluate((node) => {
            node.style.fontSize = '80px';
        });
        await expect(rule).toBeHidden();
        await meta.locator(':scope > :last-child').evaluate((node) => {
            node.style.fontSize = '10px';
        });
        await expect(rule).toBeVisible();
    },
);
