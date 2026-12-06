import type { IAdminSettings } from '@pickflick/contracts';

import Button from '#components/ui/Button/Button';

import styles from './ApplicationSettings.module.scss';

function formatTime(value: string | null) {
    return value
        ? `${new Date(value).toLocaleString('en-GB', {
              timeZone: 'UTC',
              dateStyle: 'medium',
              timeStyle: 'short',
          })} UTC`
        : 'Never recorded';
}

export default function OperationalIndicators({
    data,
    isPending,
    onReload,
}: {
    data: IAdminSettings;
    isPending: boolean;
    onReload: () => void;
}) {
    const { catalog, jobs, retention } = data.indicators;
    return (
        <section aria-labelledby="admin-indicators-heading">
            <h2 id="admin-indicators-heading">Operational indicators</h2>
            <p>
                Snapshot: {formatTime(data.generatedAt)}. Refresh explicitly; these observations do
                not prove worker or provider availability.
            </p>
            <dl className={styles.settings__indicators}>
                <div>
                    <dt>Catalog configuration</dt>
                    <dd>
                        {catalog.provider === 'tmdb' ? 'TMDB' : 'PoiskKino + TheTVDB'} ·{' '}
                        {catalog.enabled ? 'Enabled' : 'Disabled'}
                    </dd>
                </div>
                <div>
                    <dt>Latest catalog cache write (all sources)</dt>
                    <dd>{formatTime(catalog.lastCacheWriteAt)}</dd>
                </div>
                <div>
                    <dt>Due Nomination deadlines</dt>
                    <dd>{jobs.dueNominations}</dd>
                </div>
                <div>
                    <dt>Pending / failed email deliveries</dt>
                    <dd>
                        {jobs.pendingEmails} / {jobs.failedEmails}
                    </dd>
                </div>
                <div>
                    <dt>Pending billing events</dt>
                    <dd>{jobs.pendingBilling}</dd>
                </div>
                <div>
                    <dt>Last successful Admin audit cleanup</dt>
                    <dd>{formatTime(retention.lastCompletedAt)}</dd>
                </div>
                <div>
                    <dt>Deleted in last cleanup / still eligible</dt>
                    <dd>
                        {retention.deletedEvents} / {retention.eligibleEvents}
                    </dd>
                </div>
            </dl>
            <Button onClick={onReload} loading={isPending} variant="secondary">
                Reload settings
            </Button>
        </section>
    );
}
