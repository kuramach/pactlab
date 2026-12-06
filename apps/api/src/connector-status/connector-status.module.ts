import { Module, type DynamicModule } from '@nestjs/common';
import type { PublicConnectorStatus } from '@pactlab/contracts';
import { CONNECTOR_STATUS, ConnectorStatusController, SignedInConnectorStatusController } from './connector-status.controller';

/** The public connector status (T-214j): what this environment's keys make live. */
@Module({})
export class ConnectorStatusModule {
  static register(status: PublicConnectorStatus): DynamicModule {
    return { module: ConnectorStatusModule, controllers: [ConnectorStatusController, SignedInConnectorStatusController], providers: [{ provide: CONNECTOR_STATUS, useValue: status }] };
  }
}
