import 'server-only';

import type { IAdminOverview } from '@pickflick/contracts';

import { requestApi } from '#lib/api.server';

export const getAdminOverview = () => requestApi<IAdminOverview>('/admin/overview');
