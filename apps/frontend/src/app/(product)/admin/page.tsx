import { adminClubsQuerySchema, adminUsersQuerySchema, HTTP_STATUS } from '@pickflick/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getAccount } from '#api/account.server';
import {
    getAdminClubs,
    getAdminOverview,
    getAdminSettings,
    getAdminUsers,
} from '#api/admin.server';
import { buildLoginPath } from '#api/auth-session.server';
import AdminShell from '#components/shells/AdminShell/AdminShell';
import SystemState from '#components/shells/SystemState/SystemState';
import { ApiError } from '#lib/api.server';

import ApplicationSettings from './_components/ApplicationSettings';
import Clubs from './_components/Clubs';
import Overview from './_components/Overview';
import Users from './_components/Users';

type TSearchValue = string | string[] | undefined;

export const metadata: Metadata = {
    title: 'Admin Panel — PickFlick',
    robots: { index: false, follow: false },
};
export default async function AdminPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, TSearchValue>>;
}) {
    const { tab, ...parameters } = await searchParams;
    const view = parseFilters(tab, parameters);
    if (!view)
        return (
            <SystemState
                variant="application-error"
                title="Invalid Admin filters"
                description="Open the Admin view again to reset its filters."
                isSignedIn
                retryHref="/admin"
            />
        );
    const items = [
        {
            href: '/admin',
            label: 'Overview',
            icon: 'overview' as const,
            current: view.tab === 'overview',
        },
        {
            href: '/admin?tab=users',
            label: 'Users',
            icon: 'members' as const,
            current: view.tab === 'users',
        },
        {
            href: '/admin?tab=clubs',
            label: 'Clubs',
            icon: 'clubs' as const,
            current: view.tab === 'clubs',
        },
        {
            href: '/admin?tab=application',
            label: 'Application settings',
            icon: 'settings' as const,
            current: view.tab === 'application',
        },
    ];
    let panel;
    let account;
    try {
        panel = await loadPanel(view);
        account = await getAccount();
    } catch (error) {
        return renderFailure(error, view.tab);
    }
    return (
        <AdminShell clubItems={[]} items={items} account={account}>
            {panel}
        </AdminShell>
    );
}

function renderFailure(error: unknown, view: 'users' | 'clubs' | 'overview' | 'application') {
    const path = view === 'overview' ? '/admin' : `/admin?tab=${view.toLowerCase()}`;
    if (
        !(
            error instanceof ApiError ||
            error instanceof TypeError ||
            (error instanceof DOMException && error.name === 'TimeoutError')
        )
    )
        throw error;
    if (error instanceof ApiError && error.status === HTTP_STATUS.UNAUTHORIZED)
        redirect(buildLoginPath(path));
    const isForbidden = error instanceof ApiError && error.status === HTTP_STATUS.FORBIDDEN;
    const unavailableTitle = `Admin ${view === 'overview' ? view : view[0]!.toUpperCase() + view.slice(1)} unavailable`;
    return (
        <SystemState
            title={isForbidden ? 'App Admin access required' : unavailableTitle}
            description={
                isForbidden
                    ? 'Your account cannot open application administration.'
                    : 'The Admin view could not be loaded. Try again when the service is available.'
            }
            isSignedIn
            variant={isForbidden ? 'members-only' : 'application-error'}
            retryHref={isForbidden ? undefined : path}
        />
    );
}

function parseFilters(tab: TSearchValue, parameters: Record<string, TSearchValue>) {
    if (tab === 'application' && Object.keys(parameters).length === 0)
        return { tab: 'application' as const };
    if (tab === undefined && Object.keys(parameters).length === 0)
        return { tab: 'overview' as const };
    if (tab === 'users') {
        const result = adminUsersQuerySchema.safeParse(parameters);
        if (result.success) return { tab: 'users' as const, query: result.data };
    }
    if (tab === 'clubs') {
        const result = adminClubsQuerySchema.safeParse(parameters);
        if (result.success) return { tab: 'clubs' as const, query: result.data };
    }
    return null;
}

async function loadPanel(view: NonNullable<ReturnType<typeof parseFilters>>) {
    switch (view.tab) {
        case 'application': {
            const data = await getAdminSettings();
            return <ApplicationSettings key={data.revision} data={data} />;
        }
        case 'users':
            return <Users data={await getAdminUsers(view.query)} query={view.query} />;
        case 'clubs':
            return <Clubs data={await getAdminClubs(view.query)} query={view.query} />;
        case 'overview':
            return <Overview data={await getAdminOverview()} />;
    }
}
