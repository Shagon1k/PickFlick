'use client';

import Link from 'next/link';
import { type ReactNode, useState } from 'react';

import styles from '#components/shells/product-navigation.module.scss';
import { useProductOverlay } from '#components/shells/product-overlay';
import type { TShellMenuItem } from '#components/shells/shell-navigation';
import Icon from '#components/ui/Icon/Icon';
import { signOutAndRedirect } from '#lib/auth-client';
import { getOfflineMessage } from '#lib/offline';

function FilmMenuItem({ item }: { item: TShellMenuItem }) {
    // Hub sections share a persistent frame, so a route change alone would leave the strip open.
    const { closeOverlay } = useProductOverlay();
    const content = (
        <>
            <Icon className={styles.menuIcon} name={item.icon ?? 'circle'} />
            <b>{item.label}</b>
        </>
    );

    return 'href' in item ? (
        <Link
            aria-current={item.current ? 'page' : undefined}
            className={styles.filmFrame}
            data-press-feedback
            href={item.href}
            onClick={() => closeOverlay()}
        >
            {content}
        </Link>
    ) : (
        <SignOutMenuItem content={content} />
    );
}

interface IFilmStripProps {
    items: readonly TShellMenuItem[];
    label: string;
}

export default function FilmStrip({ items, label }: IFilmStripProps) {
    return (
        <div className={styles.filmStrip}>
            <nav aria-label={label}>
                {items.map((item) => (
                    <FilmMenuItem item={item} key={item.label} />
                ))}
            </nav>
        </div>
    );
}

function SignOutMenuItem({ content }: { content: ReactNode }) {
    const [isPending, setIsPending] = useState(false);
    const [error, setError] = useState('');

    async function handleSignOut() {
        const offline = getOfflineMessage();
        if (offline) {
            setError(offline);
            return;
        }
        setIsPending(true);
        setError('');
        try {
            await signOutAndRedirect();
        } catch {
            setError('Sign out failed. Please try again.');
            setIsPending(false);
        }
    }

    return (
        <>
            <button
                aria-busy={isPending || undefined}
                className={styles.filmFrame}
                data-shell-action="sign-out"
                disabled={isPending}
                onClick={handleSignOut}
                type="button"
            >
                {content}
            </button>
            {error ? (
                <span aria-live="assertive" className={styles.signOutError} role="alert">
                    {error}
                </span>
            ) : null}
        </>
    );
}
