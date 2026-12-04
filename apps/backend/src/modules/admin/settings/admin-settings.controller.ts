import { Body, Controller, Get, Header, Put, Query } from '@nestjs/common';
import { adminSettingsCommandSchema, type TAdminSettingsCommand } from '@pickflick/contracts';

import { EMPTY_REQUEST, ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe.js';
import type { IAuthUser } from '../../auth/auth.types.js';
import { CurrentUser } from '../../auth/decorators/current-user.decorator.js';
import { AdminSettingsService } from './admin-settings.service.js';

@Controller('admin/settings')
export class AdminSettingsController {
    constructor(private readonly settings: AdminSettingsService) {}

    @Get()
    @Header('Cache-Control', 'private, no-store')
    getSettings(
        @Query(EMPTY_REQUEST) query: Record<string, never>,
        @CurrentUser() user: IAuthUser,
    ) {
        return this.settings.get(user.id);
    }

    @Put()
    @Header('Cache-Control', 'private, no-store')
    updateSettings(
        @CurrentUser() user: IAuthUser,
        @Query(EMPTY_REQUEST) query: Record<string, never>,
        @Body(new ZodValidationPipe(adminSettingsCommandSchema)) body: TAdminSettingsCommand,
    ) {
        return this.settings.update(user.id, body);
    }
}
