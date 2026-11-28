import { Module, type DynamicModule } from '@nestjs/common';
import { ResellerAdminController, ResellerApplicationController, ResellerCustomerController, ResellerPortalController } from './resellers.controller';
import { RESELLER_SETTINGS, ResellersService, type ResellerSettings } from './resellers.service';

/** The reseller program (T-093). Global so billing can tag, discount and accrue from Stripe events. */
@Module({})
export class ResellersModule {
  static register(settings: ResellerSettings): DynamicModule {
    return {
      module: ResellersModule,
      global: true,
      controllers: [ResellerApplicationController, ResellerPortalController, ResellerCustomerController, ResellerAdminController],
      providers: [ResellersService, { provide: RESELLER_SETTINGS, useValue: settings }],
      exports: [ResellersService],
    };
  }
}
