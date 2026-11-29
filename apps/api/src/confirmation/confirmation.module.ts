import { Module, type DynamicModule } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { DOCUMENT_OBJECT_STORE, type DocumentObjectStore } from '../documents/documents.repository';
import { PhasesModule } from '../phases/phases.module';
import { ConfirmationController } from './confirmation.controller';
import { ConfirmationService } from './confirmation.service';

/**
 * Buyer protection at close (T-197, ADR 0072). Given the app's own documents and QoE modules, so the
 * pass reads the same intake checklist and quality-of-earnings view the buyer sees; findings are global.
 */
@Module({})
export class ConfirmationModule {
  static register(deps: { documents: DynamicModule; qoe: DynamicModule; store: DocumentObjectStore }): DynamicModule {
    return {
      module: ConfirmationModule,
      imports: [PhasesModule, deps.documents, deps.qoe],
      controllers: [ConfirmationController],
      providers: [ConfirmationService, DealAccess, { provide: DOCUMENT_OBJECT_STORE, useValue: deps.store }],
    };
  }
}
