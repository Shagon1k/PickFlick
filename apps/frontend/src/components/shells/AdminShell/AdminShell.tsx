import type { IAccountProfile } from '@pickflick/contracts';
import type { ReactNode } from 'react';

import ProductChrome from '#components/shells/ProductChrome/ProductChrome';
import SectionNavigation from '#components/shells/SectionNavigation/SectionNavigation';
import {
    canonicalRoutes,
    type IShellNavigationItem,
    type IShellRouteMap,
} from '#components/shells/shell-navigation';
import shells from '#components/shells/shells.module.scss';

import styles from './AdminShell.module.scss';

interface IAdminShellProps {
    children: ReactNode;
    account?: IAccountProfile;
    clubItems: readonly IShellNavigationItem[];
    items: readonly IShellNavigationItem[];
    routes?: IShellRouteMap;
}

export default function AdminShell({
    children,
    account,
    clubItems,
    items,
    routes = canonicalRoutes,
}: IAdminShellProps) {
    return (
        <ProductChrome
            isAdmin
            clubItems={clubItems}
            currentArea="admin"
            routes={routes}
            adminItems={items}
        >
            <main className={`${shells.controlMain} ${shells.adminMain} ${styles.adminShell}`}>
                <header className={shells.pageHeading}>
                    <div>
                        <p className={shells.eyebrow}>Application control</p>
                        <h1>Admin Panel</h1>
                        <p>
                            Monitor the PickFlick platform with privacy-safe operational summaries.
                        </p>
                    </div>
                    <div className={styles.adminShell__identity}>
                        <strong>{account?.displayName ?? 'App Admin'}</strong>
                        <span>Application admin</span>
                    </div>
                </header>
                <SectionNavigation items={items} label="Admin sections" account={account} />
                <div className={shells.controlContent}>{children}</div>
            </main>
        </ProductChrome>
    );
}
