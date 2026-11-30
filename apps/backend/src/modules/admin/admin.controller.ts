import { Body, Controller, Get, Header, Param, Put, Query } from '@nestjs/common';
import {
    adminUsersQuerySchema,
    adminUserStatusSchema,
    type TAdminUsersQuery,
    type TAdminUserStatusRequest,
} from '@pickflick/contracts';

import {
    EMPTY_REQUEST,
    UUID_PARAM,
    ZodValidationPipe,
} from '../../common/pipes/zod-validation.pipe.js';
import type { IAuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { AdminService } from './admin.service.js';
import { AdminUsersService } from './admin-users.service.js';

@Controller('admin')
export class AdminController {
    constructor(
        private readonly admin: AdminService,
        private readonly users: AdminUsersService,
    ) {}

    @Get('users')
    @Header('Cache-Control', 'private, no-store')
    listUsers(
        @CurrentUser() user: IAuthUser,
        @Query(new ZodValidationPipe(adminUsersQuerySchema)) query: TAdminUsersQuery,
    ) {
        return this.users.list(user.id, query);
    }

    @Put('users/:userId/status')
    @Header('Cache-Control', 'private, no-store')
    setUserStatus(
        @Query(EMPTY_REQUEST) query: Record<string, never>,
        @CurrentUser() user: IAuthUser,
        @Param('userId', UUID_PARAM) targetId: string,
        @Body(new ZodValidationPipe(adminUserStatusSchema)) body: TAdminUserStatusRequest,
    ) {
        return this.users.setStatus(user.id, targetId, body);
    }

    @Get('overview')
    @Header('Cache-Control', 'private, no-store')
    getOverview(@CurrentUser() user: IAuthUser) {
        return this.admin.getOverview(user.id);
    }
}
