import { Module, type DynamicModule } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { CleanTeamService } from './clean-team.service';
import { CleanTeamController, PublicConfirmationsController, ThirdPartyConfirmationsController } from './confirmations.controller';
import { ThirdPartyConfirmationsService } from './third-party-confirmations.service';
import { RinseVerifiedSourcesController, VerifiedSourceSignInsController, VerifiedSourcesController, XeroSignInsController } from './verified-sources.controller';
import {
  VERIFIED_SOURCE_DEPENDENCIES,
  VerifiedSourcesService,
  type VerifiedSourceDependencies,
} from './verified-sources.service';

/** Verified source extraction (T-200, ADR 0078): the ledger and CRM pulls, staged disclosure, the clean team and independent confirmations. */
@Module({})
export class VerifiedSourcesModule {
  static register(deps: VerifiedSourceDependencies): DynamicModule {
    return {
      module: VerifiedSourcesModule,
      controllers: [VerifiedSourcesController, VerifiedSourceSignInsController, RinseVerifiedSourcesController, XeroSignInsController, CleanTeamController, ThirdPartyConfirmationsController, PublicConfirmationsController],
      providers: [
        VerifiedSourcesService,
        CleanTeamService,
        ThirdPartyConfirmationsService,
        DealAccess,
        { provide: VERIFIED_SOURCE_DEPENDENCIES, useValue: deps },
      ],
    };
  }
}
