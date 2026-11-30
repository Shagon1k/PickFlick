import { Controller, Get, Header } from '@nestjs/common';

import type { IAuthUser } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { AdminService } from './admin.service.js';

@Controller('admin')
export class AdminController {
    constructor(private readonly admin: AdminService) {}

    @Get('overview')
    @Header('Cache-Control', 'private, no-store')
    getOverview(@CurrentUser() user: IAuthUser) {
        return this.admin.getOverview(user.id);
    }
}
