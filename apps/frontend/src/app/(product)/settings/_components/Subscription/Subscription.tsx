import { getBilling, getFreeClubChoice } from '#api/billing.server';

import SubscriptionPanel from './SubscriptionPanel';

export default async function Subscription({ checkout }: { checkout?: string | string[] }) {
    const [summary, choice] = await Promise.allSettled([getBilling(), getFreeClubChoice()]);
    if (summary.status === 'rejected') console.error('Subscription status could not be loaded.');
    if (choice.status === 'rejected') console.error('Your Club choice could not be loaded.');
    return (
        <SubscriptionPanel
            initial={summary.status === 'fulfilled' ? summary.value : null}
            initialChoice={choice.status === 'fulfilled' ? choice.value : null}
            checkout={typeof checkout === 'string' ? checkout : undefined}
        />
    );
}
