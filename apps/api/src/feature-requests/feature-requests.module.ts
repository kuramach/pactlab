import { Module, type DynamicModule } from '@nestjs/common';
import { AdminFeatureRequestsController, FeatureRequestCallbackController, FeatureRequestsController } from './feature-requests.controller';
import { FEATURE_REQUEST_SETTINGS, FeatureRequestsService, type FeatureRequestSettings } from './feature-requests.service';

/** Feature requests from the help chat: triage, approval into a task, and the requester's own view (T-176). */
@Module({})
export class FeatureRequestsModule {
  static register(settings: FeatureRequestSettings): DynamicModule {
    return {
      module: FeatureRequestsModule,
      controllers: [AdminFeatureRequestsController, FeatureRequestsController, FeatureRequestCallbackController],
      providers: [FeatureRequestsService, { provide: FEATURE_REQUEST_SETTINGS, useValue: settings }],
    };
  }
}
