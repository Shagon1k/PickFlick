import type { IAdminOverview } from '@pickflick/contracts';

import Alert from '#components/ui/Alert/Alert';
import LocalTime from '#components/ui/LocalTime/LocalTime';
import Table from '#components/ui/Table/Table';

import styles from '../page.module.scss';
import RefreshOverview from './RefreshOverview';

const CURRENCY = new Intl.NumberFormat('en', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
});
const CENTS_PER_EURO = 100;
const PERCENT_SCALE = 100;
const COUNTS = new Intl.NumberFormat('en');

export default function Overview({ data }: { data: IAdminOverview }) {
    const { totals, activity, billing } = data;
    const statistics = [
        {
            label: 'Total users',
            value: COUNTS.format(totals.users),
            detail: `+${COUNTS.format(totals.newUsers)} this month`,
        },
        {
            label: 'Total Clubs',
            value: COUNTS.format(totals.clubs),
            detail: `+${COUNTS.format(totals.newClubs)} this month`,
        },
        {
            label: 'Active subscriptions',
            value: COUNTS.format(totals.pro),
            detail: 'Paid Pro access',
        },
        {
            label: 'Monthly recurring revenue',
            value: CURRENCY.format(totals.recurringRevenueCents / CENTS_PER_EURO),
            detail: 'Estimate · €5/mo',
        },
    ];
    const activities = [
        ['New registrations', activity.registrations],
        ['Clubs created', activity.clubsCreated],
        ['Sessions created', activity.sessionsCreated],
        ['Subscription updates', activity.subscriptionUpdates],
    ] as const;
    const plans = [
        { label: 'Pro monthly', count: totals.pro },
        { label: 'Free', count: totals.free },
    ];
    const hasBillingDelay =
        billing.unreconciled + billing.overdue + billing.failures + billing.pendingEvents > 0;
    return (
        <div className={styles.overview}>
            <section aria-label="Platform totals" className={styles.overview__statistics}>
                {statistics.map((statistic) => (
                    <article key={statistic.label}>
                        <span>{statistic.label}</span>
                        <strong>{statistic.value}</strong>
                        <small>{statistic.detail}</small>
                    </article>
                ))}
            </section>
            <div className={styles.overview__grid}>
                <section className={styles.overview__panel} aria-labelledby="activity-title">
                    <header>
                        <h2 id="activity-title">Operational activity</h2>
                        <span>Today · UTC</span>
                    </header>
                    <dl className={styles.overview__activity}>
                        {activities.map(([label, count]) => (
                            <div key={label}>
                                <dt>{label}</dt>
                                <dd>{COUNTS.format(count)}</dd>
                            </div>
                        ))}
                    </dl>
                </section>
                <section className={styles.overview__panel} aria-labelledby="mix-title">
                    <header>
                        <h2 id="mix-title">Subscription mix</h2>
                        <span>{COUNTS.format(totals.users)} users</span>
                    </header>
                    {plans.map((plan) => {
                        const percentage = totals.users
                            ? (plan.count / totals.users) * PERCENT_SCALE
                            : 0;
                        return (
                            <div className={styles.overview__mix} key={plan.label}>
                                <div>
                                    <span>{plan.label}</span>
                                    <span>
                                        {COUNTS.format(plan.count)} · {percentage.toFixed(1)}%
                                    </span>
                                </div>
                                <meter
                                    aria-label={plan.label}
                                    min={0}
                                    max={totals.users || 1}
                                    value={plan.count}
                                >
                                    {percentage.toFixed(1)}%
                                </meter>
                            </div>
                        );
                    })}
                </section>
            </div>
            <section className={styles.overview__health} aria-labelledby="health-title">
                <h2 id="health-title">Health &amp; freshness</h2>
                {data.health.status !== 'ready' ? (
                    <Alert tone="warning">
                        A dependency is unavailable. The health checks below show the current
                        result.
                    </Alert>
                ) : null}
                {hasBillingDelay ? (
                    <Alert tone="warning">
                        Billing updates are pending or delayed. Subscription totals reflect the last
                        saved provider state.
                    </Alert>
                ) : null}
                <Table
                    caption="Operational health"
                    columns={[
                        { key: 'indicator', header: 'Indicator' },
                        { key: 'state', header: 'State' },
                    ]}
                    rows={[
                        ...data.health.checks.map((check) => ({
                            id: check.name,
                            cells: {
                                indicator:
                                    check.name === 'database' ? 'Database' : 'Object storage',
                                state: check.status === 'up' ? 'Available' : 'Unavailable',
                            },
                        })),
                        {
                            id: 'unreconciled',
                            cells: {
                                indicator: 'Subscriptions awaiting first reconciliation',
                                state: COUNTS.format(billing.unreconciled),
                            },
                        },
                        {
                            id: 'overdue',
                            cells: {
                                indicator: 'Subscriptions due for reconciliation',
                                state: COUNTS.format(billing.overdue),
                            },
                        },
                        {
                            id: 'failures',
                            cells: {
                                indicator: 'Subscription reconciliation failures',
                                state: COUNTS.format(billing.failures),
                            },
                        },
                        {
                            id: 'events',
                            cells: {
                                indicator: 'Pending billing events',
                                state: COUNTS.format(billing.pendingEvents),
                            },
                        },
                    ]}
                />
                <p>
                    Periods use UTC. Snapshot: <LocalTime value={data.generatedAt} />. Refresh to
                    read current data.
                </p>
                <p>
                    Oldest saved subscription reconciliation:{' '}
                    {billing.oldestReconciledAt ? (
                        <LocalTime value={billing.oldestReconciledAt} />
                    ) : (
                        'None recorded'
                    )}
                    .
                </p>
                <p>
                    Counts exclude anonymized accounts and deleted Clubs. Pro follows paid-through
                    access; the revenue estimate excludes paused, overdue and cancelling
                    subscriptions. It is before tax, refunds and provider fees.
                </p>
                <RefreshOverview />
            </section>
        </div>
    );
}
