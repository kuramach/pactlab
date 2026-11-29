import { Module, type DynamicModule } from '@nestjs/common';
import { ResellerAdminController, ResellerApplicationController, ResellerCustomerController, ResellerPortalController } from './resellers.controller';
import { CertificationAdminController, CertificationController, ResellerCodeController } from './certification/certification.controller';
import { CertificationService } from './certification/certification.service';
import { RESELLER_SETTINGS, ResellersService, type ResellerSettings } from './resellers.service';

/** The reseller program (T-093) and its certification (T-191). Global so billing can tag, discount and accrue from Stripe events. */
@Module({})
export class ResellersModule {
  static register(settings: ResellerSettings): DynamicModule {
    return {
      module: ResellersModule,
      global: true,
      controllers: [ResellerApplicationController, ResellerPortalController, ResellerCustomerController, ResellerAdminController, CertificationController, ResellerCodeController, CertificationAdminController],
      providers: [ResellersService, CertificationService, { provide: RESELLER_SETTINGS, useValue: settings }],
      exports: [ResellersService],
    };
  }
}
