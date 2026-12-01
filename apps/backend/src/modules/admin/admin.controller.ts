import { Body, Controller, Get, Header, Param, Put, Query } from '@nestjs/common';
import {
    adminClubOperationSchema,
    adminClubsQuerySchema,
    adminUsersQuerySchema,
    adminUserStatusSchema,
    type TAdminClubOperation,
    type TAdminClubsQuery,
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
import { AdminClubOperationsService } from './clubs/admin-club-operations.service.js';
import { AdminClubsService } from './clubs/admin-clubs.service.js';

@Controller('admin')
export class AdminController {
    constructor(
        private readonly admin: AdminService,
        private readonly users: AdminUsersService,
        private readonly clubs: AdminClubsService,
        private readonly clubOperations: AdminClubOperationsService,
    ) {}

    @Get('clubs')
    @Header('Cache-Control', 'private, no-store')
    listClubs(
        @CurrentUser() user: IAuthUser,
        @Query(new ZodValidationPipe(adminClubsQuerySchema)) query: TAdminClubsQuery,
    ) {
        return this.clubs.list(user.id, query);
    }

    @Get('clubs/:clubId/targets')
    @Header('Cache-Control', 'private, no-store')
    listTransferTargets(
        @Query(EMPTY_REQUEST) query: Record<string, never>,
        @CurrentUser() user: IAuthUser,
        @Param('clubId', UUID_PARAM) clubId: string,
    ) {
        return this.clubs.targets(user.id, clubId);
    }

    @Put('clubs/:clubId/operation')
    @Header('Cache-Control', 'private, no-store')
    operateClub(
        @CurrentUser() user: IAuthUser,
        @Param('clubId', UUID_PARAM) clubId: string,
        @Query(EMPTY_REQUEST) query: Record<string, never>,
        @Body(new ZodValidationPipe(adminClubOperationSchema)) body: TAdminClubOperation,
    ) {
        return this.clubOperations.execute(user.id, clubId.toLowerCase(), body);
    }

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
