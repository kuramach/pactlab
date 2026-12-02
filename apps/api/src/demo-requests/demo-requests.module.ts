import { Module, type DynamicModule } from '@nestjs/common';
import { DemoRequestsAdminController, DemoRequestsController } from './demo-requests.controller';
import { DEMO_REQUEST_SETTINGS, DemoRequestsService, type DemoRequestSettings } from './demo-requests.service';

/** The website's Book a demo form (T-214g): always on; Pactlab is told by email and in the operator console. */
@Module({})
export class DemoRequestsModule {
  static register(settings: DemoRequestSettings): DynamicModule {
    return {
      module: DemoRequestsModule,
      controllers: [DemoRequestsController, DemoRequestsAdminController],
      providers: [DemoRequestsService, { provide: DEMO_REQUEST_SETTINGS, useValue: settings }],
    };
  }
}
