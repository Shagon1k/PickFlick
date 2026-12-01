import { Module } from '@nestjs/common';

import { HealthModule } from '../health/health.module.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { AdminUsersService } from './admin-users.service.js';

@Module({
    imports: [HealthModule],
    controllers: [AdminController],
    providers: [AdminService, AdminUsersService],
})
export class AdminModule {}
