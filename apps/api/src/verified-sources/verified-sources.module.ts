import { Module, type DynamicModule } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { VerifiedSourceSignInsController, VerifiedSourcesController } from './verified-sources.controller';
import {
  VERIFIED_SOURCE_DEPENDENCIES,
  VerifiedSourcesService,
  type VerifiedSourceDependencies,
} from './verified-sources.service';

/** Verified source extraction (T-200, ADR 0078), slice 1: the ledger. */
@Module({})
export class VerifiedSourcesModule {
  static register(deps: VerifiedSourceDependencies): DynamicModule {
    return {
      module: VerifiedSourcesModule,
      controllers: [VerifiedSourcesController, VerifiedSourceSignInsController],
      providers: [
        VerifiedSourcesService,
        DealAccess,
        { provide: VERIFIED_SOURCE_DEPENDENCIES, useValue: deps },
      ],
    };
  }
}
