'use client';

import {
    ADMIN_USERS_SEARCH_MAX_LENGTH,
    type IAdminUser,
    type IAdminUsers,
    type TAdminUsersQuery,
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

import { changeUserStatus } from '../actions';
import styles from '../page.module.scss';
import StatusConfirmation from './StatusConfirmation';

const COLUMNS = [
    { key: 'user', header: 'User' },
    { key: 'role', header: 'Role' },
    { key: 'plan', header: 'Tier' },
    { key: 'clubs', header: 'Clubs', isNumeric: true },
    { key: 'joined', header: 'Joined' },
    { key: 'status', header: 'Status' },
    { key: 'action', header: <span className="visually-hidden">Actions</span> },
];

export default function Users({ data, query }: { data: IAdminUsers; query: TAdminUsersQuery }) {
    const router = useRouter();
    const [isPending, startTransition] = useTransition();
    const [target, setTarget] = useState<{ user: IAdminUser; requestId: string } | null>(null);
    const [isOpen, setIsOpen] = useState(false);
    const [hasDialogExited, setHasDialogExited] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const triggerRef = useRef<HTMLElement | null>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const isSuspending = target?.user.status === 'ACTIVE';
    const countLabel = data.total === 1 ? '1 user' : `${data.total} users`;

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

    function handleQuery(patch: Partial<TAdminUsersQuery>) {
        const offline = getOfflineMessage();
        setError(offline ?? '');
        if (offline) return;
        const next = { ...query, page: 1, ...patch };
        const parameters = new URLSearchParams({
            tab: 'users',
            q: next.q,
            status: next.status,
            page: String(next.page),
        });
        startTransition(() => router.replace(`/admin?${parameters}`, { scroll: false }));
    }

    function handleOpen(user: IAdminUser) {
        triggerRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        setTarget({ user, requestId: crypto.randomUUID() });
        setError('');
        setHasDialogExited(false);
        setIsOpen(true);
    }

    function handleConfirm(confirmation: string) {
        if (!target) return;
        const offline = getOfflineMessage();
        setError(offline ?? '');
        if (offline) return;
        startTransition(async () => {
            try {
                const result = await changeUserStatus(target.user.id, {
                    requestId: target.requestId,
                    status: isSuspending ? 'SUSPENDED' : 'ACTIVE',
                    confirmation,
                });
                if (!result.ok) {
                    setError(result.message);
                    return;
                }
                setMessage(
                    result.result.status === 'SUSPENDED'
                        ? `Suspension recorded. ${result.result.revokedSessions} authentication sessions revoked. Club content remains intact.`
                        : 'Reinstatement recorded. A new sign-in is required; previous sessions remain revoked. Refresh Users to check current access.',
                );
                setIsOpen(false);
                startTransition(() => router.refresh());
            } catch {
                setError(
                    'The outcome could not be confirmed. Retry this confirmation safely, or refresh Users to check the current status.',
                );
            }
        });
    }

    return (
        <section className={styles.users} aria-label="User administration" aria-busy={isPending}>
            <div className={styles.users__toolbar} ref={toolbarRef}>
                <TableSearch
                    label="Search name or email"
                    maxLength={ADMIN_USERS_SEARCH_MAX_LENGTH}
                    value={query.q}
                    onSearch={(text) => handleQuery({ q: text })}
                />
                <Select
                    id="admin-user-status"
                    label="Filter user status"
                    isLabelHidden
                    shouldReserveMessage={false}
                    disabled={isPending}
                    value={query.status}
                    data={[
                        { value: 'ALL', label: 'All statuses' },
                        { value: 'ACTIVE', label: 'Active' },
                        { value: 'SUSPENDED', label: 'Suspended' },
                    ]}
                    onChange={(status) =>
                        handleQuery({
                            status: status === 'ACTIVE' || status === 'SUSPENDED' ? status : 'ALL',
                        })
                    }
                />
                <span role="status">{isPending ? 'Loading users…' : countLabel}</span>
            </div>
            {message ? <Alert tone="success">{message}</Alert> : null}
            {error && !isOpen ? <Alert tone="danger">{error}</Alert> : null}
            <Table
                caption="Users"
                variant="management"
                columns={COLUMNS}
                emptyMessage="No users match these filters."
                isLoading={isPending}
                rows={data.items.map((user) => ({
                    id: user.id,
                    cells: {
                        user: (
                            <div className={styles.users__identity}>
                                <Avatar name={user.displayName} src={null} />
                                <div>
                                    <strong>{user.displayName}</strong>
                                    <span>{user.email}</span>
                                </div>
                            </div>
                        ),
                        role: user.appRole === 'APP_ADMIN' ? 'App Admin' : 'User',
                        plan:
                            user.plan === 'PRO' ? (
                                <span className={styles.users__pro}>Pro</span>
                            ) : (
                                'Free'
                            ),
                        clubs: user.clubCount,
                        joined: (
                            <span className={styles.users__date}>
                                {new Date(user.createdAt).toLocaleDateString('en-GB', {
                                    day: '2-digit',
                                    month: 'short',
                                    year: 'numeric',
                                    timeZone: 'UTC',
                                })}
                            </span>
                        ),
                        status: (
                            <span className={styles.users__status} data-status={user.status}>
                                {user.status === 'ACTIVE' ? 'Active' : 'Suspended'}
                            </span>
                        ),
                        action: (
                            <Button
                                variant={
                                    user.status === 'ACTIVE' ? 'secondary-danger' : 'secondary'
                                }
                                disabled={isPending}
                                onClick={() => handleOpen(user)}
                                aria-label={`${user.status === 'ACTIVE' ? 'Suspend' : 'Reinstate'} ${user.displayName}`}
                            >
                                {user.status === 'ACTIVE' ? 'Suspend' : 'Reinstate'}
                            </Button>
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
                    Refresh Users
                </Button>
            </div>
            {target ? (
                <StatusConfirmation
                    user={target.user}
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
