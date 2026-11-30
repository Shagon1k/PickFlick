'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import Alert from '#components/ui/Alert/Alert';
import Button from '#components/ui/Button/Button';
import { getOfflineMessage } from '#lib/offline';

export default function RefreshOverview() {
    const router = useRouter();
    const [message, setMessage] = useState('');
    const [isPending, startTransition] = useTransition();
    function handleRefresh() {
        const offline = getOfflineMessage();
        setMessage(offline ?? '');
        if (!offline) startTransition(() => router.refresh());
    }
    return (
        <div>
            <Button onClick={handleRefresh} loading={isPending}>
                Refresh overview
            </Button>
            {message ? <Alert tone="warning">{message}</Alert> : null}
            <span className="visually-hidden" role="status">
                {isPending ? 'Refreshing overview…' : ''}
            </span>
        </div>
    );
}
