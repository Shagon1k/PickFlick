'use client';

import {
    ADMIN_CLUBS_SEARCH_MAX_LENGTH,
    type IAdminClub,
    type IAdminClubs,
    type TAdminClubsQuery,
} from '@pickflick/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';

import Alert from '#components/ui/Alert/Alert';
import Avatar from '#components/ui/Avatar/Avatar';
import Button from '#components/ui/Button/Button';
import Select from '#components/ui/Select/Select';
import Table from '#components/ui/Table/Table';
import TableSearch from '#components/ui/TableSearch/TableSearch';
import { getOfflineMessage } from '#lib/offline';

import { changeAdminClub } from '../actions';
import styles from '../page.module.scss';
import ClubConfirmation from './ClubConfirmation';

const SHORT_ID_LENGTH = 8;

const COLUMNS = [
    { key: 'club', header: 'Club' },
    { key: 'owner', header: 'Owner' },
    { key: 'members', header: 'Members', isNumeric: true },
    { key: 'sessions', header: 'Sessions', isNumeric: true },
    { key: 'plan', header: 'Plan' },
    { key: 'created', header: 'Created' },
    { key: 'action', header: <span className="visually-hidden">Actions</span> },
];

export default function Clubs({ data, query }: { data: IAdminClubs; query: TAdminClubsQuery }) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [target, setTarget] = useState<{
        club: IAdminClub;
        action: 'TRANSFER' | 'DELETE';
        requestId: string;
    } | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [hasDialogExited, setHasDialogExited] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const triggerRef = useRef<HTMLElement | null>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const countLabel = data.total === 1 ? '1 Club' : `${data.total} Clubs`;

    useEffect(() => {
        if (!hasDialogExited || isPending || !triggerRef.current) return;
        const trigger = triggerRef.current;
        triggerRef.current = null;
        const destination =
            trigger.isConnected && !trigger.matches(':disabled, [inert], [inert] *')
                ? trigger
                : toolbarRef.current?.querySelector('input');
        destination?.focus();
    }, [hasDialogExited, isPending]);

    function handleQuery(patch: Partial<TAdminClubsQuery>) {
        const offline = getOfflineMessage();
        setError(offline ?? '');
        if (offline) return;
        const next = { ...query, page: 1, ...patch };
        const parameters = new URLSearchParams({
            tab: 'clubs',
            q: next.q,
            plan: next.plan,
            page: String(next.page),
        });
        startTransition(() => router.replace(`/admin?${parameters}`, { scroll: false }));
    }

    function handleOpen(club: IAdminClub, action: 'TRANSFER' | 'DELETE') {
        triggerRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setTarget({ club, action, requestId: crypto.randomUUID() });
        setError('');
        setHasDialogExited(false);
        setIsOpen(true);
    }

    function handleConfirm(confirmation: string, newOwnerId: string) {
        if (!target) return;
        const offline = getOfflineMessage();
        setError(offline ?? '');
        if (offline) return;
        startTransition(async () => {
            try {
                const result = await changeAdminClub(target.club.id, {
                    requestId: target.requestId,
                    action: target.action,
                    ...(target.action === 'TRANSFER' ? { newOwnerId } : {}),
                    confirmation,
                });
                if (!result.ok) {
                    setError(result.message);
                    return;
                }
                setMessage(
                    result.result.action === 'TRANSFER'
                        ? 'Ownership transfer recorded. Subscriptions stay with their accounts; Club limits follow the new Admin. Refresh Clubs to check current ownership.'
                        : 'Club deletion recorded. Member access and pending invitations are revoked. Subscriptions remain unchanged.',
                );
                setIsOpen(false);
                startTransition(() => router.refresh());
            } catch {
                setError(
                    'The outcome could not be confirmed. Retry this confirmation safely, or refresh Clubs to check the current state.',
                );
            }
        });
    }

    return (
        <section className={styles.users} aria-label="Club administration" aria-busy={isPending}>
            <div className={styles.users__toolbar} ref={toolbarRef}>
                <TableSearch
                    label="Search Club or owner"
                    maxLength={ADMIN_CLUBS_SEARCH_MAX_LENGTH}
                    value={query.q}
                    onSearch={(text) => handleQuery({ q: text })}
                />
                <Select
                    id="admin-club-plan"
                    label="Filter plan"
                    isLabelHidden
                    shouldReserveMessage={false}
                    disabled={isPending}
                    value={query.plan}
                    data={[
                        { value: 'ALL', label: 'All plans' },
                        { value: 'PRO', label: 'Pro' },
                        { value: 'FREE', label: 'Free' },
                    ]}
                    onChange={(plan) =>
                        handleQuery({ plan: plan === 'FREE' || plan === 'PRO' ? plan : 'ALL' })
                    }
                />
                <span role="status">{isPending ? 'Loading Clubs…' : countLabel}</span>
            </div>
            {message ? <Alert tone="success">{message}</Alert> : null}
            {error && !isOpen ? <Alert tone="danger">{error}</Alert> : null}
            <Table
                caption="Clubs"
                variant="management"
                columns={COLUMNS}
                emptyMessage="No Clubs match these filters."
                isLoading={isPending}
                rows={data.items.map((club) => ({
                    id: club.id,
                    cells: {
                        club: (
                            <div className={styles.users__identity}>
                                <Avatar src={null} name={club.name} size="medium" />
                                <div>
                                    <strong>{club.name}</strong>
                                    <span>
                                        {club.id.slice(0, SHORT_ID_LENGTH)} ·{' '}
                                        {club.lifecycle === 'ACTIVE' ? 'Active' : 'Archived'}
                                    </span>
                                </div>
                            </div>
                        ),
                        owner: club.owner?.displayName ?? 'No Admin',
                        members: club.memberCount,
                        sessions: club.sessionCount,
                        plan: (
                            <span className={club.plan === 'PRO' ? styles.users__pro : undefined}>
                                {club.plan === 'PRO' ? 'Pro' : 'Free'}
                            </span>
                        ),
                        created: (
                            <span className={`${styles.users__date} ${styles.clubs__date}`}>
                                {new Date(club.createdAt).toLocaleDateString('en-GB', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                    timeZone: 'UTC',
                                })}
                            </span>
                        ),
                        action: (
                            <div className={styles.clubs__actions}>
                                <Button
                                    variant="secondary"
                                    size="small"
                                    disabled={isPending}
                                    aria-label={`Transfer ${club.name}`}
                                    onClick={() => handleOpen(club, 'TRANSFER')}
                                >
                                    Transfer
                                </Button>
                                <Button
                                    variant="secondary-danger"
                                    size="small"
                                    disabled={isPending}
                                    aria-label={`Delete ${club.name}`}
                                    onClick={() => handleOpen(club, 'DELETE')}
                                >
                                    Delete
                                </Button>
                            </div>
                        ),
                    },
                }))}
            />
            <div className={styles.users__pagination}>
                <Button
                    variant="secondary"
                    disabled={isPending || data.page <= 1}
                    onClick={() => handleQuery({ page: data.page - 1 })}
                >
                    Previous
                </Button>
                <span>
                    Page {data.page} of {data.pages}
                </span>
                <Button
                    variant="secondary"
                    disabled={isPending || data.page >= data.pages}
                    onClick={() => handleQuery({ page: data.page + 1 })}
                >
                    Next
                </Button>
                <Button
                    variant="ghost"
                    disabled={isPending}
                    onClick={() => handleQuery({ page: data.page })}
                >
                    Refresh Clubs
                </Button>
            </div>
            {target ? (
                <ClubConfirmation
                    key={target.requestId}
                    club={target.club}
                    action={target.action}
                    open={isOpen}
                    isPending={isPending}
                    error={error}
                    onConfirm={handleConfirm}
                    onClose={() => {
                        setIsOpen(false);
                        setError('');
                    }}
                    onExitTransitionEnd={() => setHasDialogExited(true)}
                />
            ) : null}
        </section>
    );
}
