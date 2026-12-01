'use client';

import type { IAdminUser } from '@pickflick/contracts';

import Alert from '#components/ui/Alert/Alert';
import ConfirmDialog from '#components/ui/ConfirmDialog/ConfirmDialog';

import styles from '../page.module.scss';

export default function StatusConfirmation({
    user,
    open,
    isPending,
    error,
    onConfirm,
    onClose,
    onExitTransitionEnd,
}: {
    user: IAdminUser;
    open: boolean;
    isPending: boolean;
    error: string;
    onConfirm: (confirmation: string) => void;
    onClose: () => void;
    onExitTransitionEnd: () => void;
}) {
    const isSuspending = user.status === 'ACTIVE';
    return (
        <ConfirmDialog
            open={open}
            variant="management"
            title={`${isSuspending ? 'Suspend' : 'Reinstate'} ${user.displayName}?`}
            word={user.displayName}
            inputId="admin-user-confirmation"
            confirmLabel={isSuspending ? 'Suspend user' : 'Reinstate user'}
            tone={isSuspending ? 'danger' : 'neutral'}
            isPending={isPending}
            onConfirm={onConfirm}
            onClose={onClose}
            onExitTransitionEnd={onExitTransitionEnd}
            status={error ? <Alert tone="danger">{error}</Alert> : undefined}
        >
            <p>
                {isSuspending
                    ? 'They will be signed out everywhere and blocked from signing in until reinstated.'
                    : 'They can sign in again. Previous sessions stay revoked. Roles, Club memberships and subscriptions do not change.'}
            </p>
            {isSuspending ? (
                <p className={styles.users__notice}>
                    This immediately revokes every active session. Club content remains intact.
                </p>
            ) : null}
        </ConfirmDialog>
    );
}
