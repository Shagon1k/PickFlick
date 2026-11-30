'use client';

import type { IAccountProfile } from '@pickflick/contracts';
import Link from 'next/link';
import { useState } from 'react';

import styles from '#components/shells/product-navigation.module.scss';
import type { IShellNavigationItem } from '#components/shells/shell-navigation';
import Avatar from '#components/ui/Avatar/Avatar';
import Icon from '#components/ui/Icon/Icon';
import { signOutAndRedirect } from '#lib/auth-client';

interface ISectionNavigationProps {
    items: readonly IShellNavigationItem[];
    account?: IAccountProfile;
    label: string;
}

export default function SectionNavigation({ items, label, account }: ISectionNavigationProps) {
    const [signOutError, setSignOutError] = useState('');
    const [isSigningOut, setIsSigningOut] = useState(false);
    return (
        <aside aria-label={label} className={styles.sectionSidebar}>
            {account ? (
                <div className={styles.sectionSidebar__identity}>
                    <Avatar name={account.displayName} src={account.avatarUrl} />
                    <div>
                        <strong>{account.displayName}</strong>
                        <span>Application admin</span>
                    </div>
                </div>
            ) : null}
            <nav>
                {items.map((item) => (
                    <Link
                        aria-current={item.current ? 'page' : undefined}
                        data-press-feedback
                        href={item.href}
                        key={item.label}
                    >
                        <Icon className={styles.menuIcon} name={item.icon ?? 'circle'} />
                        {item.label}
                    </Link>
                ))}
            </nav>
            {account ? (
                <div className={styles.sectionSidebar__actions}>
                    <button
                        type="button"
                        disabled={isSigningOut}
                        onClick={() => {
                            setIsSigningOut(true);
                            setSignOutError('');
                            void signOutAndRedirect().catch(() => {
                                setIsSigningOut(false);
                                setSignOutError('Sign out failed. Please try again.');
                            });
                        }}
                    >
                        <Icon name="sign-out" />
                        Sign out
                    </button>
                    <p role="status">{signOutError}</p>
                </div>
            ) : null}
        </aside>
    );
}
