import { Module, type DynamicModule } from '@nestjs/common';
import { LeadsAdminController, LeadsController } from './leads.controller';
import { LEAD_SETTINGS, LeadsService, type LeadSettings } from './leads.service';
import { NurtureSweep } from './nurture-sweep';

/** Marketing leads and the nurture sweep (T-088, ADR 0077); every switch off by default. */
@Module({})
export class LeadsModule {
  static register(settings: LeadSettings): DynamicModule {
    return {
      module: LeadsModule,
      controllers: [LeadsController, LeadsAdminController],
      providers: [LeadsService, NurtureSweep, { provide: LEAD_SETTINGS, useValue: settings }],
      exports: [NurtureSweep],
    };
  }
}
