import { Module, type DynamicModule } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { DOCUMENT_OBJECT_STORE, type DocumentObjectStore } from '../documents/documents.repository';
import { MetricsModule } from '../metrics/metrics.module';
import { PhasesModule } from '../phases/phases.module';
import { SellerController } from './seller.controller';
import { SellerService } from './seller.service';

/**
 * Seller success (T-196, ADR 0073). Given the app's own valuation module, so the guidance reads the
 * same runs the seller sees; findings are global, metrics and claims their own modules.
 */
@Module({})
export class SellerModule {
  static register(deps: { valuation: DynamicModule; store: DocumentObjectStore }): DynamicModule {
    return {
      module: SellerModule,
      imports: [PhasesModule, MetricsModule, deps.valuation],
      controllers: [SellerController],
      providers: [SellerService, DealAccess, { provide: DOCUMENT_OBJECT_STORE, useValue: deps.store }],
    };
  }
}
