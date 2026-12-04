import { Body, Controller, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';

import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { SessionUser } from '../auth/auth.service.js';
import { createFundTransferSchema, type CreateFundTransferDto } from './dto/create-fund-transfer.dto.js';
import { FundTransfersService, type FundTransferResponse } from './fund-transfers.service.js';

/**
 * Fund transfers out of a position, nested like its lots: both positions must belong to the JWT's
 * user (404 otherwise). The legs are read and deleted through the lot endpoints.
 */
@Controller('positions/:positionId/transfers')
@UseGuards(JwtAuthGuard)
export class FundTransfersController {
  constructor(private readonly transfers: FundTransfersService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: SessionUser,
    @Param('positionId', ParseUUIDPipe) positionId: string,
    @Body(new ZodValidationPipe(createFundTransferSchema)) dto: CreateFundTransferDto,
  ): Promise<FundTransferResponse> {
    return this.transfers.create(user.id, positionId, dto);
  }
}
