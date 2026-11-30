'use client';

import { Modal as MantineModal } from '@mantine/core';
import clsx from 'clsx';
import type { ReactNode } from 'react';

import styles from './Modal.module.scss';

const FADE_DURATION_MS = 200;

export interface IModalProps {
    open: boolean;
    title: string;
    children: ReactNode;
    actions?: ReactNode;
    onClose: () => void;
    onExitTransitionEnd?: () => void;
    isDismissible?: boolean;
    tone?: 'neutral' | 'danger';
    variant?: 'default' | 'management';
}

export default function Modal({
    actions,
    children,
    isDismissible = true,
    onClose,
    onExitTransitionEnd,
    open,
    title,
    tone = 'neutral',
    variant = 'default',
}: IModalProps) {
    return (
        <MantineModal
            centered
            classNames={{
                root: styles.modal__root,
                overlay: styles.modal__overlay,
                inner: styles.modal__inner,
                content: clsx(
                    styles.modal,
                    tone === 'danger' && styles['m-danger'],
                    variant === 'management' && styles['m-management'],
                ),
                header: styles.modal__header,
                title: styles.modal__title,
                body: styles.modal__body,
            }}
            closeOnClickOutside={isDismissible}
            closeOnEscape={isDismissible}
            onClose={onClose}
            onExitTransitionEnd={onExitTransitionEnd}
            opened={open}
            padding={0}
            returnFocus
            size={
                variant === 'management'
                    ? 'min(520px, calc(100vw - 32px))'
                    : 'min(440px, calc(100vw - 32px))'
            }
            title={title}
            transitionProps={{
                duration: FADE_DURATION_MS,
                transition: variant === 'management' ? 'fade' : 'fade-down',
            }}
            trapFocus
            unstyled
            // The prototype dialog closes through its own actions, Escape, or the overlay.
            withCloseButton={false}
        >
            <div className={styles.modal__content}>{children}</div>
            {actions ? <div className={styles.modal__actions}>{actions}</div> : null}
        </MantineModal>
    );
}
