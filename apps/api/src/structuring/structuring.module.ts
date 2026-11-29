import { Module, type DynamicModule } from '@nestjs/common';
import { DealAccess } from '../deals/deal-access';
import { StructuringController } from './structuring.controller';
import { STRUCTURING_FILES, StructuringService, type StructuringFiles } from './structuring.service';

/** Seller pre-sale structuring readiness (T-122, ADR 0075). */
@Module({})
export class StructuringModule {
  static register(files: StructuringFiles): DynamicModule {
    return { module: StructuringModule, controllers: [StructuringController], providers: [StructuringService, DealAccess, { provide: STRUCTURING_FILES, useValue: files }] };
  }
}
