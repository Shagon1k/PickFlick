'use client';

import type { TFreeClubChoice } from '@pickflick/contracts';
import { useState, useTransition } from 'react';

import Alert from '#components/ui/Alert/Alert';
import Button from '#components/ui/Button/Button';
import Select from '#components/ui/Select/Select';
import { getOfflineMessage } from '#lib/offline';

import { saveFreeClub } from '../../billing-actions';
import styles from './SubscriptionPanel.module.scss';

export default function FreeClubChoice({
    summary,
    onSave,
}: {
    summary: TFreeClubChoice;
    onSave: (clubId: string) => void;
}) {
    const clubs = summary.usage.clubs;
    const saved = clubs.some((club) => club.id === summary.freeClubId) ? summary.freeClubId : null;
    const [choice, setChoice] = useState(saved);
    const selectedClub = clubs.find((club) => club.id === choice);
    const [message, setMessage] = useState('');
    const [isPending, startTransition] = useTransition();
    function handleSave() {
        const offline = getOfflineMessage();
        if (offline) return setMessage(offline);
        setMessage('');
        startTransition(async () => {
            try {
                const result = await saveFreeClub({ clubId: choice });
                if (!result.ok) return setMessage(result.message);
                onSave(result.data);
            } catch {
                setMessage('Your Club choice could not be saved. Try again.');
            }
        });
    }
    if (clubs.length <= 1) return null;
    return (
        <section aria-labelledby="free-club-title" className={styles.card}>
            <h2 id="free-club-title">Your Club on Free</h2>
            <p>
                Choose one active Club for new Sessions, past Session imports and invitations on
                Free. You can change this choice at any time. Pro access continues through your paid
                period.
            </p>
            {summary.plan === 'FREE' && !saved ? (
                <Alert tone="warning">
                    Choose a Club to enable new work. Your history and existing Session
                    participation remain available.
                </Alert>
            ) : null}
            <Select
                id="free-club-choice"
                label="Club to use on Free"
                value={choice}
                onChange={setChoice}
                disabled={isPending}
                placeholder="Choose a Club"
                shouldReserveMessage={false}
                data={clubs.map((club) => ({ value: club.id, label: club.name }))}
            />
            {selectedClub ? (
                <p>
                    On Free, {selectedClub.name} allows {selectedClub.freeMemberLimit} members. At{' '}
                    {selectedClub.freeMemberLimit}, Sessions are available and invitations are
                    blocked; above {selectedClub.freeMemberLimit}, remove members before starting
                    new work. Archived Clubs stay archived.
                </p>
            ) : (
                <p>
                    Choose a Club to see its saved Free member limit. Archived Clubs stay archived.
                </p>
            )}
            <div>
                <Button
                    onClick={handleSave}
                    disabled={!choice || choice === saved}
                    loading={isPending}
                >
                    Save Club choice
                </Button>
            </div>
            {saved ? (
                <p role="status">Saved Club: {clubs.find((club) => club.id === saved)?.name}.</p>
            ) : null}
            {message ? <Alert tone="danger">{message}</Alert> : null}
        </section>
    );
}
