'use client';

import type { IAdminClub, IAdminTransferTarget } from '@pickflick/contracts';
import { useEffect, useState } from 'react';

import Alert from '#components/ui/Alert/Alert';
import Button from '#components/ui/Button/Button';
import Modal from '#components/ui/Modal/Modal';
import Select from '#components/ui/Select/Select';
import TextInput from '#components/ui/TextInput/TextInput';

import { loadTransferTargets } from '../actions';
import styles from '../page.module.scss';

const SHORT_ID_LENGTH = 8;

export default function ClubConfirmation({
    club,
    action,
    open,
    isPending,
    error,
    onConfirm,
    onClose,
    onExitTransitionEnd,
}: {
    club: IAdminClub;
    action: 'TRANSFER' | 'DELETE';
    open: boolean;
    isPending: boolean;
    error: string;
    onConfirm: (confirmation: string, newOwnerId: string) => void;
    onClose: () => void;
    onExitTransitionEnd: () => void;
}) {
    const [confirmation, setConfirmation] = useState('');
    const [targets, setTargets] = useState<IAdminTransferTarget[] | null>(null);
    const [targetError, setTargetError] = useState('');
    const [newOwnerId, setNewOwnerId] = useState('');
    const isTransfer = action === 'TRANSFER';
    useEffect(() => {
        if (!isTransfer) return;
        let isCurrent = true;
        void loadTransferTargets(club.id)
            .then((result) => {
                if (!isCurrent) return;
                if (result.ok) {
                    setTargets(result.items);
                    if (result.items.length === 0)
                        setTargetError(
                            'No eligible active members. Invite a member before transferring ownership.',
                        );
                } else setTargetError(result.message);
            })
            .catch(() => {
                if (isCurrent)
                    setTargetError(
                        'Transfer targets could not be loaded. Close and reopen the dialog to retry.',
                    );
            });
        return () => {
            isCurrent = false;
        };
    }, [club.id, isTransfer]);
    const feedback = error || targetError;
    const isLoadingTargets = targets === null && !targetError;
    const canConfirm =
        confirmation === club.name && (!isTransfer || Boolean(newOwnerId)) && !isPending;
    return (
        <Modal
            open={open}
            title={`${isTransfer ? 'Transfer' : 'Delete'} ${club.name}?`}
            variant="management"
            tone="danger"
            isDismissible={!isPending}
            onClose={onClose}
            onExitTransitionEnd={onExitTransitionEnd}
            actions={
                <>
                    <Button variant="secondary" disabled={isPending} onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        variant="danger"
                        disabled={!canConfirm}
                        loading={isPending}
                        onClick={() => onConfirm(confirmation, newOwnerId)}
                    >
                        {isTransfer ? 'Transfer ownership' : 'Delete Club'}
                    </Button>
                </>
            }
        >
            <p>
                {isTransfer
                    ? 'Choose a current active member as the new Admin. The previous Admin becomes a Member; shared Session history stays intact.'
                    : 'Delete this Club and revoke member access and pending invitations. Only Clubs without any Session history can be deleted.'}
            </p>
            <p className={styles.users__notice}>
                {isTransfer
                    ? 'Subscriptions stay with their accounts. Club limits follow the new Admin’s plan; over-limit Clubs retain history and restrict new work.'
                    : 'This cannot be undone. An audit tombstone and Club metadata remain. Personal subscriptions are not cancelled or refunded.'}
            </p>
            <TextInput
                id="admin-club-confirmation"
                autoComplete="off"
                label={`Type ${club.name} to confirm`}
                value={confirmation}
                disabled={isPending}
                onChange={(event) => setConfirmation(event.currentTarget.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && canConfirm) onConfirm(confirmation, newOwnerId);
                }}
            />
            {isTransfer ? (
                <>
                    <Select
                        id="admin-new-owner"
                        label="New owner"
                        value={newOwnerId}
                        disabled={isPending || !targets?.length}
                        placeholder="Choose a current member"
                        data={(targets ?? []).map((target) => ({
                            value: target.id,
                            label: `${target.displayName} · ${target.id.slice(-SHORT_ID_LENGTH)}`,
                        }))}
                        onChange={(value) => setNewOwnerId(value ?? '')}
                    />
                    {isLoadingTargets ? <p role="status">Loading eligible members…</p> : null}
                </>
            ) : null}
            {feedback ? <Alert tone="danger">{feedback}</Alert> : null}
        </Modal>
    );
}
