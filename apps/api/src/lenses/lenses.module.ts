import { Global, Module } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { DealLensesController, OrganizationLensesController } from './lenses.controller';
import { LensesService } from './lenses.service';

/** Pack lens selection (T-218, ADR 0083). Global: pact creation records the starting selection through it. */
@Global()
@Module({ controllers: [OrganizationLensesController, DealLensesController], providers: [LensesService, DealAccess], exports: [LensesService] })
export class LensesModule {}
