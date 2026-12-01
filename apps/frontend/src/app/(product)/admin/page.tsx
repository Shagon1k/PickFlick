import { adminUsersQuerySchema, HTTP_STATUS } from '@pickflick/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getAccount } from '#api/account.server';
import { getAdminOverview, getAdminUsers } from '#api/admin.server';
import { buildLoginPath } from '#api/auth-session.server';
import AdminShell from '#components/shells/AdminShell/AdminShell';
import SystemState from '#components/shells/SystemState/SystemState';
import { ApiError } from '#lib/api.server';

import Overview from './_components/Overview';
import Users from './_components/Users';

export const metadata: Metadata = {
    title: 'Admin Panel — PickFlick',
    robots: { index: false, follow: false },
};
export default async function AdminPage({
    searchParams,
}: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const { tab, ...parameters } = await searchParams;
    const isUsers = tab === 'users';
    const query = adminUsersQuerySchema.safeParse(parameters);
    if ((tab !== undefined && !isUsers) || !query.success)
        return (
            <SystemState
                variant="application-error"
                title="Invalid Admin filters"
                description="Open Users again to reset the search and status filters."
                isSignedIn
                retryHref="/admin?tab=users"
            />
        );
    const items = [
        { href: '/admin', label: 'Overview', icon: 'overview' as const, current: !isUsers },
        { href: '/admin?tab=users', label: 'Users', icon: 'members' as const, current: isUsers },
    ];
    let overview;
    let users;
    let account;
    try {
        if (isUsers) users = await getAdminUsers(query.data);
        else overview = await getAdminOverview();
        account = await getAccount();
    } catch (error) {
        return renderFailure(error, isUsers);
    }
    return (
        <AdminShell clubItems={[]} items={items} account={account}>
            {users ? <Users data={users} query={query.data} /> : null}
            {overview ? <Overview data={overview} /> : null}
        </AdminShell>
    );
}

function renderFailure(error: unknown, isUsers: boolean) {
    const path = isUsers ? '/admin?tab=users' : '/admin';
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
    const unavailableTitle = isUsers ? 'Admin Users unavailable' : 'Admin overview unavailable';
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
