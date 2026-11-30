'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

import { useAccount } from '#components/account/account-context';
import PendingInvites from '#components/clubs/PendingInvites/PendingInvites';
import NotificationsProvider from '#components/notifications/NotificationsProvider/NotificationsProvider';
import AutoHideHeader from '#components/shells/AutoHideHeader/AutoHideHeader';
import Brand from '#components/shells/Brand/Brand';
import MobileProductNavigation from '#components/shells/MobileProductNavigation/MobileProductNavigation';
import ProductHeaderActions from '#components/shells/ProductHeaderActions/ProductHeaderActions';
import ProductOverlayProvider from '#components/shells/ProductOverlayProvider/ProductOverlayProvider';
import ProductSearch from '#components/shells/ProductSearch/ProductSearch';
import {
    buildAccountNavigation,
    buildMobileNavigation,
    buildProductNavigation,
    canonicalRoutes,
    type IShellNavigationItem,
    type IShellRouteMap,
    type TShellArea,
} from '#components/shells/shell-navigation';
import styles from '#components/shells/shells.module.scss';
import SiteFooter from '#components/shells/SiteFooter/SiteFooter';
import ButtonLink from '#components/ui/Button/ButtonLink';
import Icon from '#components/ui/Icon/Icon';

interface IProductChromeProps {
    isAdmin?: boolean;
    children: ReactNode;
    clubItems: readonly IShellNavigationItem[];
    /** `recovery` marks error states, where no product destination is current. */
    currentArea: TShellArea;
    libraryItems?: readonly IShellNavigationItem[] | undefined;
    adminItems?: readonly IShellNavigationItem[] | undefined;
    routes?: IShellRouteMap | undefined;
    sessionBackHref?: string;
    settingsItems?: readonly IShellNavigationItem[] | undefined;
}

/** The header, footer, and mobile navigation every signed-in shell shares. */
export default function ProductChrome({
    isAdmin = false,
    children,
    clubItems,
    currentArea,
    libraryItems,
    adminItems,
    routes = canonicalRoutes,
    sessionBackHref,
    settingsItems,
}: IProductChromeProps) {
    const { account } = useAccount();
    const shouldShowAdmin = isAdmin || account?.appRole === 'APP_ADMIN';
    const desktopItems =
        currentArea === 'session' ? [] : buildProductNavigation(routes, currentArea);
    return (
        <ProductOverlayProvider>
            <NotificationsProvider>
                <div className={`${styles.shell} ${styles.productShell}`} data-shell={currentArea}>
                    <AutoHideHeader className={styles.productHeader}>
                        <div className={styles.headerInner}>
                            <Brand href={routes.home} />
                            <nav
                                aria-label="Product navigation"
                                className={styles.productDesktopNav}
                            >
                                {desktopItems.map((item) => (
                                    <Link
                                        aria-current={item.current ? 'page' : undefined}
                                        href={item.href}
                                        key={item.label}
                                    >
                                        {item.label}
                                    </Link>
                                ))}
                            </nav>
                            <div className={styles.productHeaderControls}>
                                {sessionBackHref ? (
                                    <span className={styles.sessionHeaderBack}>
                                        <ButtonLink href={sessionBackHref} size="small">
                                            <Icon name="arrow-left" />
                                            Back to Hub
                                        </ButtonLink>
                                    </span>
                                ) : null}
                                <ProductHeaderActions
                                    accountItems={buildAccountNavigation(routes, shouldShowAdmin)}
                                />
                            </div>
                        </div>
                        <ProductSearch />
                    </AutoHideHeader>
                    {children}
                    <SiteFooter routes={routes} />
                    <PendingInvites />
                    <MobileProductNavigation
                        entries={buildMobileNavigation({
                            isAdmin: shouldShowAdmin,
                            clubItems,
                            currentArea,
                            libraryItems,
                            adminItems,
                            routes,
                            settingsItems,
                        })}
                    />
                </div>
            </NotificationsProvider>
        </ProductOverlayProvider>
    );
}
