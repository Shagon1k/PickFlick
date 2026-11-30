import { HTTP_STATUS } from '@pickflick/contracts';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getAccount } from '#api/account.server';
import { getAdminOverview } from '#api/admin.server';
import { buildLoginPath } from '#api/auth-session.server';
import AdminShell from '#components/shells/AdminShell/AdminShell';
import SystemState from '#components/shells/SystemState/SystemState';
import { ApiError } from '#lib/api.server';

import Overview from './_components/Overview';

export const metadata: Metadata = {
    title: 'Admin Panel — PickFlick',
    robots: { index: false, follow: false },
};
const ITEMS = [{ href: '/admin', label: 'Overview', icon: 'overview' as const, current: true }];

export default async function AdminPage() {
    let data;
    let account;
    try {
        data = await getAdminOverview();
        account = await getAccount();
    } catch (error) {
        return renderFailure(error);
    }
    return (
        <AdminShell clubItems={[]} items={ITEMS} account={account}>
            <Overview data={data} />
        </AdminShell>
    );
}

function renderFailure(error: unknown) {
    if (
        !(
            error instanceof ApiError ||
            error instanceof TypeError ||
            (error instanceof DOMException && error.name === 'TimeoutError')
        )
    )
        throw error;
    if (error instanceof ApiError && error.status === HTTP_STATUS.UNAUTHORIZED)
        redirect(buildLoginPath('/admin'));
    const isForbidden = error instanceof ApiError && error.status === HTTP_STATUS.FORBIDDEN;
    return (
        <SystemState
            title={isForbidden ? 'App Admin access required' : 'Admin overview unavailable'}
            description={
                isForbidden
                    ? 'Your account cannot open application administration.'
                    : 'The overview could not be loaded. Try again when the service is available.'
            }
            isSignedIn
            variant={isForbidden ? 'members-only' : 'application-error'}
            retryHref={isForbidden ? undefined : '/admin'}
        />
    );
}
