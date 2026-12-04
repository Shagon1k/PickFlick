import { Module } from '@nestjs/common';

import { HealthModule } from '../health/health.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { AdminUsersService } from './admin-users.service.js';
import { AdminClubOperationsService } from './clubs/admin-club-operations.service.js';
import { AdminClubsService } from './clubs/admin-clubs.service.js';
import { AdminSettingsController } from './settings/admin-settings.controller.js';
import { AdminSettingsService } from './settings/admin-settings.service.js';

@Module({
    imports: [HealthModule, NotificationsModule],
    controllers: [AdminController, AdminSettingsController],
    providers: [
        AdminService,
        AdminUsersService,
        AdminClubsService,
        AdminClubOperationsService,
        AdminSettingsService,
    ],
})
export class AdminModule {}
