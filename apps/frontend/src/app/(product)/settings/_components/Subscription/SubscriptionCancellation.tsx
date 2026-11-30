'use client';

import type { IBillingSummary } from '@pickflick/contracts';
import { useState, useTransition } from 'react';

import Alert from '#components/ui/Alert/Alert';
import Button from '#components/ui/Button/Button';
import ConfirmDialog from '#components/ui/ConfirmDialog/ConfirmDialog';
import { getOfflineMessage } from '#lib/offline';

import { changeSubscriptionCancellation } from '../../billing-actions';
import styles from './SubscriptionPanel.module.scss';

export default function SubscriptionCancellation({
    summary,
    onChange,
}: {
    summary: IBillingSummary;
    onChange: (summary: IBillingSummary) => void;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [message, setMessage] = useState('');
    const [isPending, startTransition] = useTransition();
    const [willCancel, setWillCancel] = useState(!summary.cancelAtPeriodEnd);
    const label = summary.cancelAtPeriodEnd ? 'Resume subscription' : 'Cancel at period end';
    const confirmationLabel = willCancel ? 'Cancel at period end' : 'Resume subscription';
    function handleConfirm(confirmation: string) {
        const offline = getOfflineMessage();
        if (offline) return setMessage(offline);
        setMessage('');
        startTransition(async () => {
            try {
                const result = await changeSubscriptionCancellation({
                    cancelAtPeriodEnd: willCancel,
                    confirmation,
                });
                if (!result.ok) return setMessage(result.message);
                onChange(result.data);
                setIsOpen(false);
            } catch {
                setMessage(
                    'The subscription change could not be confirmed. Refresh its status before trying again.',
                );
            }
        });
    }
    if (!summary.status || summary.status === 'ENDED' || summary.status === 'PENDING') return null;
    return (
        <section aria-labelledby="cancel-subscription-title" className={styles.danger}>
            <h2 id="cancel-subscription-title">
                {summary.cancelAtPeriodEnd ? 'Resume subscription' : 'Cancel subscription'}
            </h2>
            <p>
                Cancellation stops renewal at the end of the billing period. Confirmed paid access
                continues through the date shown above. Club and Session history stays in place.
                Resume before the subscription ends to keep renewing monthly.
            </p>
            <div>
                <Button
                    variant="secondary-danger"
                    disabled={!summary.isEnabled || isPending}
                    onClick={() => {
                        setMessage('');
                        setWillCancel(!summary.cancelAtPeriodEnd);
                        setIsOpen(true);
                    }}
                >
                    {label}
                </Button>
            </div>
            <ConfirmDialog
                open={isOpen}
                title={confirmationLabel}
                word="CONFIRM"
                inputId="subscription-confirmation"
                confirmLabel={confirmationLabel}
                isPending={isPending}
                onClose={() => setIsOpen(false)}
                onConfirm={handleConfirm}
                tone={willCancel ? 'danger' : 'neutral'}
                status={message ? <Alert tone="danger">{message}</Alert> : null}
            >
                <p>
                    {willCancel
                        ? 'Your subscription will stop renewing. Free limits apply after the paid period; your data stays.'
                        : 'Your subscription will renew monthly again at €5 plus applicable tax.'}
                </p>
            </ConfirmDialog>
        </section>
    );
}
