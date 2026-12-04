import { Module } from '@nestjs/common';

import { IncomeModule } from '../income/income.module.js';
import { PositionsModule } from '../positions/positions.module.js';
import { PricesModule } from '../prices/prices.module.js';
import { DegiroImportsController, ImportsController } from './imports.controller.js';
import { ImportsService } from './imports.service.js';
import { PostImportTasks } from './post-import.tasks.js';
import { TradeImportWriter } from './trade-import.writer.js';
import { TradeImportPlanner } from './trade-import.planner.js';
import { SessionModule } from '../auth/session.module.js';

/** Imports trades from brokers (Trade Republic and DEGIRO), on top of the `PositionsModule`/`PricesModule` lots and prices. */
@Module({
  imports: [PositionsModule, PricesModule, SessionModule, IncomeModule],
  controllers: [ImportsController, DegiroImportsController],
  providers: [ImportsService, TradeImportPlanner, TradeImportWriter, PostImportTasks],
})
export class ImportsModule {}
