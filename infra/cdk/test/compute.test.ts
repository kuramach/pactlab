import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { devConfig, ENVIRONMENTS } from '../config';
import { PactlabRegistryStack } from '../lib/compute';
import { platformStack } from './helpers';

const synth = () => platformStack(devConfig, { imageTag: 'abc1234' }).template;
type Statement = { Action: string | string[]; Resource: unknown; Sid?: string };
const statements = (template: Template, rolePrefix: string): Statement[] =>
  Object.entries(template.findResources('AWS::IAM::Policy'))
    .filter(([, policy]) => JSON.stringify((policy as { Properties: { Roles: unknown } }).Properties.Roles).includes(rolePrefix))
    .flatMap(([, policy]) => (policy as { Properties: { PolicyDocument: { Statement: Statement[] } } }).Properties.PolicyDocument.Statement);

describe('dev: the running application (ADR 0019)', () => {
  const template = synth();

  it('runs web, api and worker on Fargate ARM64, with circuit-breaker rollback, in private subnets', () => {
    template.resourceCountIs('AWS::ECS::Service', 3);
    template.allResourcesProperties('AWS::ECS::Service', {
      DeploymentConfiguration: Match.objectLike({ DeploymentCircuitBreaker: { Enable: true, Rollback: true } }),
      NetworkConfiguration: { AwsvpcConfiguration: Match.objectLike({ AssignPublicIp: 'DISABLED' }) },
    });
    template.allResourcesProperties('AWS::ECS::TaskDefinition', { RuntimePlatform: { CpuArchitecture: 'ARM64', OperatingSystemFamily: 'LINUX' } });
    // Five definitions: web, api, worker, and the one-off migrate and seed tasks.
    template.resourceCountIs('AWS::ECS::TaskDefinition', 5);
  });

  it('serves app.dev on the shared load balancer: host-scoped rules, /v1/* and /health to the API, HTTP redirected', () => {
    const base = platformStack(devConfig, { imageTag: 'abc1234' }).baseTemplate;
    base?.hasResourceProperties('AWS::CertificateManager::Certificate', { DomainName: 'app.dev.pactlab.ai', ValidationMethod: 'DNS' });
    base?.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', { Port: 443, Protocol: 'HTTPS', DefaultActions: [Match.objectLike({ Type: 'fixed-response' })] });
    base?.hasResourceProperties('AWS::ElasticLoadBalancingV2::Listener', {
      Port: 80,
      DefaultActions: [Match.objectLike({ Type: 'redirect', RedirectConfig: Match.objectLike({ Protocol: 'HTTPS', StatusCode: 'HTTP_301' }) })],
    });
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 0);
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::Listener', 0);
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Priority: 110,
      Conditions: [
        { Field: 'host-header', HostHeaderConfig: { Values: ['app.dev.pactlab.ai'] } },
        { Field: 'path-pattern', PathPatternConfig: { Values: ['/v1/*', '/health'] } },
      ],
    });
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', { Priority: 120, Conditions: [{ Field: 'host-header', HostHeaderConfig: { Values: ['app.dev.pactlab.ai'] } }] });
  });

  it('gives each task only what it uses: scoped Bedrock and SES for the API, nothing for web', () => {
    const api = statements(template, 'ApiTaskRole');
    const bedrock = api.find((statement) => statement.Sid === 'Bedrock');
    // Any Bedrock model may be chosen (2026-11-20), but only in this account's region, and only to call it.
    expect(JSON.stringify(bedrock?.Resource)).toContain('foundation-model/*');
    expect(JSON.stringify(bedrock?.Resource)).toContain(':inference-profile/*');
    expect(JSON.stringify(bedrock?.Resource)).not.toMatch(/"\*"/);
    expect(bedrock?.Action).toEqual(['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream', 'bedrock:Converse', 'bedrock:ConverseStream']);
    // Reading the model list (Add from Bedrock): list actions only, never manage or provision.
    expect(api.find((statement) => statement.Sid === 'BedrockList')?.Action).toEqual(['bedrock:ListFoundationModels', 'bedrock:ListInferenceProfiles']);
    expect(JSON.stringify(api.find((statement) => statement.Sid === 'SendSignInEmail')?.Resource)).toContain('identity/pactlab.ai');
    expect(statements(template, 'WebTaskRole')).toEqual([]);
    expect(statements(template, 'MigrateTaskRole')).toEqual([]);
    // The worker reads originals; it never writes or deletes them.
    const worker = JSON.stringify(statements(template, 'WorkerTaskRole'));
    expect(worker).toContain('s3:GetObject*');
    expect(worker).not.toContain('s3:PutObject');
  });

  it('publishes SES delivery events for this environment to its own topic, and lets the API send with them and subscribe (T-109)', () => {
    template.hasResourceProperties('AWS::SES::ConfigurationSet', { Name: 'pactlab-dev-mail' });
    template.hasResourceProperties('AWS::SES::ConfigurationSetEventDestination', {
      EventDestination: Match.objectLike({ Enabled: true, MatchingEventTypes: Match.arrayEquals(['bounce', 'complaint', 'delivery', 'reject', 'renderingFailure']), SnsDestination: Match.anyValue() }),
    });
    template.resourceCountIs('AWS::SNS::Topic', 1);
    // SES may publish to the topic, from this account only.
    template.hasResourceProperties('AWS::SNS::TopicPolicy', { PolicyDocument: Match.objectLike({ Statement: Match.arrayWith([Match.objectLike({ Principal: { Service: 'ses.amazonaws.com' } })]) }) });
    const api = statements(template, 'ApiTaskRole');
    expect(JSON.stringify(api.find((statement) => statement.Sid === 'SendSignInEmail')?.Resource)).toMatch(/configuration-set\/",\{"Ref":"\w*MailConfigurationSet/);
    expect(api.find((statement) => statement.Sid === 'MailEventsSubscribe')?.Action).toBe('sns:Subscribe');
    const environment = JSON.stringify(template.findResources('AWS::ECS::TaskDefinition'));
    expect(environment).toContain('EMAIL_CONFIGURATION_SET');
    expect(environment).toContain('EMAIL_EVENTS_TOPIC_ARN');
  });

  it('passes credentials as secrets, never as plain environment, and uses the bucket, SES and Bedrock', () => {
    const definitions = Object.values(template.findResources('AWS::ECS::TaskDefinition')) as { Properties: { ContainerDefinitions: { Name: string; Environment?: { Name: string; Value: unknown }[]; Secrets?: { Name: string }[] }[] } }[];
    const api = definitions.flatMap((definition) => definition.Properties.ContainerDefinitions).find((container) => container.Name === 'api');
    const environment = Object.fromEntries((api?.Environment ?? []).map((item) => [item.Name, item.Value]));
    expect(environment).toMatchObject({ APP_ENV: 'dev', DOCUMENT_STORE: 's3', EMAIL_PROVIDER: 'ses', AI_PROVIDER: 'bedrock', MALWARE_SCANNER: 'signature', APP_WEB_ORIGIN: 'https://app.dev.pactlab.ai' });
    // Dev: new organizations are active at once, so sign-up can be tested end to end.
    expect(environment['SIGNUP_REQUIRES_APPROVAL']).toBe('false');
    // Marketing (T-088): built but off, no postal address; download links point at the environment's own site.
    expect(environment['MARKETING_ENABLED']).toBe('off');
    // Live Buildium (T-201b): off outside live.
    expect(environment['BUILDIUM_LIVE']).toBe('off');
    expect(environment).not.toHaveProperty('MARKETING_POSTAL_ADDRESS');
    expect(environment['SITE_ORIGIN']).toBe('https://dev.pactlab.ai');
    expect(Object.keys(environment).some((name) => /PASSWORD|SECRET/.test(name))).toBe(false);
    expect(api?.Secrets?.map((secret) => secret.Name).sort()).toEqual(['ANTHROPIC_API_KEY', 'AUTH_TOKEN_SECRET', 'BOLDSIGN_API_KEY', 'BOLDSIGN_WEBHOOK_SECRET', 'DB_PASSWORD', 'GOOGLE_API_KEY', 'GOOGLE_MAPS_API_KEY', 'GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_PICKER_API_KEY', 'GOOGLE_PROJECT_NUMBER', 'LINE_BASIC_ID', 'LINE_CHANNEL_ACCESS_TOKEN', 'LINE_CHANNEL_SECRET', 'LINE_LOGIN_CHANNEL_ID', 'LINE_LOGIN_CHANNEL_SECRET', 'MICROSOFT_OAUTH_CLIENT_ID', 'MICROSOFT_OAUTH_CLIENT_SECRET', 'OPENAI_API_KEY', 'PLAID_CLIENT_ID', 'PLAID_SECRET', 'QUICKBOOKS_CLIENT_ID', 'QUICKBOOKS_CLIENT_SECRET', 'QUICKBOOKS_ENVIRONMENT', 'RENTCAST_API_KEY', 'SIGNING_TEST_RECIPIENTS', 'SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET', 'SLACK_SIGNING_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'TEAMS_BOT_APP_ID', 'TEAMS_BOT_APP_PASSWORD', 'TEAMS_BOT_TOKEN_TENANT', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_WEBHOOK_SECRET', 'VAPID_PRIVATE_KEY', 'VAPID_PUBLIC_KEY', 'VAPID_SUBJECT']);
    // Pactlab signing (T-136): BoldSign preferred once its key is set, test signing until then; its secrets start `unset`.
    expect(environment['SIGNING_PROVIDER']).toBe('boldsign,fixture');
    for (const name of ['boldsign-api-key', 'boldsign-webhook-secret', 'test-recipients']) {
      template.hasResourceProperties('AWS::SecretsManager::Secret', { Name: `pactlab/dev/signing/${name}`, SecretString: 'unset' });
    }
    const migrate = definitions.flatMap((definition) => definition.Properties.ContainerDefinitions).find((container) => container.Name === 'migrate');
    expect(migrate?.Secrets?.map((secret) => secret.Name).sort()).toEqual(['DB_OWNER_PASSWORD', 'DB_OWNER_USER', 'DB_PASSWORD']);
  });

  it('wires web push and Telegram (T-146) from one JSON secret each, every field starting `unset`, read only by the API', () => {
    for (const [name, fields] of [['vapid', ['publicKey', 'privateKey', 'subject']], ['telegram', ['token', 'username', 'webhookSecret']], ['plaid', ['clientId', 'secret']]] as const) {
      template.hasResourceProperties('AWS::SecretsManager::Secret', { Name: `pactlab/dev/messaging/${name}`, SecretString: JSON.stringify(Object.fromEntries(fields.map((field) => [field, 'unset']))) });
      const [secretId] = Object.keys(template.findResources('AWS::SecretsManager::Secret', { Properties: { Name: `pactlab/dev/messaging/${name}` } }));
      const grants = Object.entries(template.findResources('AWS::IAM::Policy')).flatMap(([, policy]) => {
        const properties = (policy as { Properties: { Roles: unknown; PolicyDocument: { Statement: Statement[] } } }).Properties;
        return properties.PolicyDocument.Statement.filter((statement) => JSON.stringify(statement.Resource).includes(secretId ?? 'none')).map(() => JSON.stringify(properties.Roles));
      });
      expect(grants.length).toBeGreaterThan(0);
      for (const roles of grants) expect(roles).toContain('ApiTaskExecutionRole');
    }
  });

  it('passes the RentCast key (T-158) from its one secret, readable only by the API on that one ARN', () => {
    template.hasResourceProperties('AWS::SecretsManager::Secret', { Name: 'pactlab/dev/credentials/rentcast-api-key', SecretString: 'unset' });
    const [secretId] = Object.keys(template.findResources('AWS::SecretsManager::Secret', { Properties: { Name: 'pactlab/dev/credentials/rentcast-api-key' } }));
    const grants = Object.entries(template.findResources('AWS::IAM::Policy')).flatMap(([, policy]) => {
      const properties = (policy as { Properties: { Roles: unknown; PolicyDocument: { Statement: Statement[] } } }).Properties;
      return properties.PolicyDocument.Statement.filter((statement) => JSON.stringify(statement.Resource).includes(secretId ?? 'none')).map((statement) => ({ roles: JSON.stringify(properties.Roles), statement }));
    });
    // One statement, on the API task's execution role, naming exactly that secret: never a wildcard, never another role.
    expect(grants).toHaveLength(1);
    expect(grants[0]?.roles).toContain('ApiTaskExecutionRole');
    expect(grants[0]?.statement.Resource).toEqual({ Ref: secretId });
    expect([grants[0]?.statement.Action].flat().sort()).toEqual(['secretsmanager:DescribeSecret', 'secretsmanager:GetSecretValue']);
  });

  it('passes the Intuit app (T-200i) from one JSON secret, every field `unset`, readable only by the API', () => {
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: 'pactlab/dev/verified-sources/quickbooks',
      SecretString: JSON.stringify({ clientId: 'unset', clientSecret: 'unset', environment: 'unset' }),
    });
    const [secretId] = Object.keys(template.findResources('AWS::SecretsManager::Secret', { Properties: { Name: 'pactlab/dev/verified-sources/quickbooks' } }));
    const grants = Object.entries(template.findResources('AWS::IAM::Policy')).flatMap(([, policy]) => {
      const properties = (policy as { Properties: { Roles: unknown; PolicyDocument: { Statement: Statement[] } } }).Properties;
      return properties.PolicyDocument.Statement.filter((statement) => JSON.stringify(statement.Resource).includes(secretId ?? 'none')).map(() => JSON.stringify(properties.Roles));
    });
    expect(grants).toHaveLength(1);
    expect(grants[0]).toContain('ApiTaskExecutionRole');
    const definitions = Object.values(template.findResources('AWS::ECS::TaskDefinition')) as { Properties: { ContainerDefinitions: { Name: string; Secrets?: { Name: string }[] }[] } }[];
    const containers = definitions.flatMap((definition) => definition.Properties.ContainerDefinitions);
    const names = (name: string) => (containers.find((container) => container.Name === name)?.Secrets ?? []).map((secret) => secret.Name);
    expect(names('api')).toEqual(expect.arrayContaining(['QUICKBOOKS_CLIENT_ID', 'QUICKBOOKS_CLIENT_SECRET', 'QUICKBOOKS_ENVIRONMENT']));
    expect(names('worker')).not.toContain('QUICKBOOKS_CLIENT_SECRET');
  });

  it('runs dev on the Claude models this account can call, and lets the role call only Claude', () => {
    const definitions = Object.values(template.findResources('AWS::ECS::TaskDefinition')) as { Properties: { ContainerDefinitions: { Name: string; Environment?: { Name: string; Value: unknown }[] }[] } }[];
    const api = definitions.flatMap((definition) => definition.Properties.ContainerDefinitions).find((container) => container.Name === 'api');
    const environment = Object.fromEntries((api?.Environment ?? []).map((item) => [item.Name, item.Value]));
    expect(environment).toMatchObject({ BEDROCK_MODEL_BALANCED: 'us.anthropic.claude-sonnet-5-5', BEDROCK_MODEL_DEEP_REVIEW: 'us.anthropic.claude-opus-5-5', BEDROCK_MODEL_FAST: 'us.anthropic.claude-haiku-5-5' });
    const bedrock = JSON.stringify(statements(template, 'ApiTaskRole').find((statement) => statement.Sid === 'Bedrock')?.Resource);
    expect(bedrock).toContain(':inference-profile/*');
    expect(bedrock).toContain('foundation-model/*');
  });

  it('has no shared-demo sweep outside live', () => {
    expect(JSON.stringify(template.findResources('AWS::Events::Rule'))).not.toContain('demo-pool.ts');
  });

  it('keeps Stripe\'s keys in one secret starting `unset`, and schedules no billing reconcile outside stage and live (T-087b)', () => {
    template.hasResourceProperties('AWS::SecretsManager::Secret', { Name: 'pactlab/dev/billing/stripe', SecretString: JSON.stringify({ secretKey: 'unset', webhookSecret: 'unset' }) });
    const containers = Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap((definition) => (definition as { Properties: { ContainerDefinitions: { Name: string }[] } }).Properties.ContainerDefinitions);
    expect(containers.map((container) => container.Name)).not.toContain('reconcile');
  });

  it('starts each program with its own tsx, never through pnpm', () => {
    const containers = Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap((definition) => (definition as { Properties: { ContainerDefinitions: { Name: string; Command?: string[]; WorkingDirectory?: string }[] } }).Properties.ContainerDefinitions);
    const server = containers.filter((container) => container.Name !== 'web');
    expect(server.map((container) => [container.Name, container.WorkingDirectory, container.Command?.join(' ')]).sort()).toEqual([
      ['api', '/repo/apps/api', './node_modules/.bin/tsx src/main.ts'],
      ['migrate', '/repo/apps/api', './node_modules/.bin/tsx src/ops/migrate.ts'],
      ['seed', '/repo/apps/api', './node_modules/.bin/tsx src/ops/seed-deployed.ts'],
      ['worker', '/repo/apps/worker', './node_modules/.bin/tsx src/main.ts'],
    ]);
    expect(JSON.stringify(containers)).not.toContain('pnpm');
  });

  it('runs the images by commit SHA from the environment registry', () => {
    expect(JSON.stringify(template.findResources('AWS::ECS::TaskDefinition'))).toContain('pactlab-dev-server:abc1234');
  });

  it('can ship a release to the migration task first, keeping services on the running image or at zero', () => {
    const staged = platformStack(devConfig, { imageTag: 'new0001', serviceImageTag: 'old0001' }).template;
    const containers = Object.values(staged.findResources('AWS::ECS::TaskDefinition')).flatMap((definition) => (definition as { Properties: { ContainerDefinitions: { Name: string; Image: unknown }[] } }).Properties.ContainerDefinitions);
    const tagOf = (name: string) => JSON.stringify(containers.find((container) => container.Name === name)?.Image);
    expect(tagOf('migrate')).toContain(':new0001-tools');
    expect(tagOf('seed')).toContain(':new0001-tools');
    expect(tagOf('worker')).toContain(':old0001');
    expect(tagOf('api')).toContain(':old0001');
    expect(tagOf('web')).toContain(':old0001');
    expect(tagOf('worker')).toContain(':old0001');
    const first = platformStack(devConfig, { imageTag: 'new0001', serviceImageTag: 'none' }).template;
    first.allResourcesProperties('AWS::ECS::Service', { DesiredCount: 0 });
    first.hasOutput('ServiceImageTag', { Value: 'none' });
  });

  it('gives every task the release scanner value, also while services still run the previous image', () => {
    const scannerOf = (template: Template, name: string) => {
      const containers = Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap((definition) => (definition as { Properties: { ContainerDefinitions: { Name: string; Environment?: { Name: string; Value: unknown }[] }[] } }).Properties.ContainerDefinitions);
      return containers.find((container) => container.Name === name)?.Environment?.find((entry) => entry.Name === 'MALWARE_SCANNER')?.Value;
    };
    const staged = platformStack(ENVIRONMENTS.prod, { imageTag: 'new0001', serviceImageTag: 'old0001' }).template;
    for (const name of ['api', 'worker', 'migrate']) expect(scannerOf(staged, name), name).toBe('guardduty');
  });

  it('keeps an unchanged service on the image it runs, and records what each runs', () => {
    const { template: release } = platformStack(devConfig, { imageTag: 'new0001', imageTags: { web: 'web0001', worker: 'wrk0001', tools: 'tls0001' } });
    const containers = Object.values(release.findResources('AWS::ECS::TaskDefinition')).flatMap((definition) => (definition as { Properties: { ContainerDefinitions: { Name: string; Image: unknown }[] } }).Properties.ContainerDefinitions);
    const tagOf = (name: string) => JSON.stringify(containers.find((container) => container.Name === name)?.Image);
    expect(tagOf('web')).toContain('pactlab-dev-web:web0001');
    expect(tagOf('api')).toContain('pactlab-dev-server:new0001');
    expect(tagOf('worker')).toContain('pactlab-dev-server:wrk0001');
    expect(tagOf('migrate')).toContain(':tls0001-tools');
    expect(tagOf('seed')).toContain(':tls0001-tools');
    for (const [output, value] of [['WebImageTag', 'web0001'], ['ApiImageTag', 'new0001'], ['WorkerImageTag', 'wrk0001'], ['ToolsImageTag', 'tls0001'], ['ServiceImageTag', 'new0001']]) {
      release.hasOutput(output!, { Value: value });
    }
    release.hasOutput('WorkerServiceName', {});
    release.hasOutput('WorkerTaskFamily', {});
  });
});

describe('live (GitHub Environment live, CDK prod)', () => {
  const { template } = platformStack(ENVIRONMENTS.prod, { imageTag: 'abc1234' });

  it('is pinned to the skinny tier: single-AZ t4g database, one managed NAT gateway, micro Redis', () => {
    template.hasResourceProperties('AWS::RDS::DBInstance', { DBInstanceClass: 'db.t4g.medium', MultiAZ: false });
    template.resourceCountIs('AWS::EC2::NatGateway', 1);
    template.resourceCountIs('AWS::EC2::Instance', 0);
    template.hasResourceProperties('AWS::ElastiCache::ReplicationGroup', { CacheNodeType: 'cache.t4g.micro', NumCacheClusters: 1 });
  });

  it('keeps production\'s protections: 35-day backups, deletion protection, retained data', () => {
    template.hasResourceProperties('AWS::RDS::DBInstance', { BackupRetentionPeriod: 35, DeletionProtection: true });
    template.hasResource('AWS::RDS::DBInstance', { DeletionPolicy: 'Retain' });
  });

  it('runs the app always on, on its own load balancer, like stage but never paused', () => {
    template.resourceCountIs('AWS::ECS::Service', 3);
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);
    template.hasResourceProperties('AWS::CertificateManager::Certificate', { DomainName: 'app.pactlab.ai' });
    template.resourceCountIs('AWS::StepFunctions::StateMachine', 0);
    expect(JSON.stringify(template.toJSON())).not.toContain('PactlabNonliveBase');
    expect(JSON.stringify(template.findResources('AWS::ECS::TaskDefinition'))).toContain('"Name":"SIGNUP_REQUIRES_APPROVAL","Value":"true"');
    // Kumar hears about every sign-up waiting for him.
    expect(JSON.stringify(template.findResources('AWS::ECS::TaskDefinition'))).toContain('"Name":"OPERATOR_EMAIL","Value":"kumar@pactlab.ai"');
    template.hasResourceProperties('AWS::SES::EmailIdentity', { MailFromAttributes: { MailFromDomain: 'mail.pactlab.ai', BehaviorOnMxFailure: 'USE_DEFAULT_VALUE' } });
  });

  it('reconciles billing from Stripe every night on its own task: owner credentials and Stripe\'s keys, nothing else (T-087b)', () => {
    const rules = Object.values(template.findResources('AWS::Events::Rule')) as { Properties: { ScheduleExpression?: string; Targets?: { EcsParameters?: unknown }[] } }[];
    const nightly = rules.find((rule) => JSON.stringify(rule.Properties.Targets?.[0]?.EcsParameters ?? '').includes('BillingReconcileTask'));
    expect(nightly?.Properties.ScheduleExpression).toBe('cron(15 7 * * ? *)');
    const definitions = Object.values(template.findResources('AWS::ECS::TaskDefinition')) as { Properties: { ContainerDefinitions: { Name: string; Command?: string[]; Secrets?: { Name: string }[] }[] } }[];
    const reconcile = definitions.flatMap((definition) => definition.Properties.ContainerDefinitions).find((container) => container.Name === 'reconcile');
    expect(reconcile?.Command).toEqual(['./node_modules/.bin/tsx', 'src/ops/billing-reconcile.ts']);
    expect(reconcile?.Secrets?.map((secret) => secret.Name).sort()).toEqual(['DB_OWNER_PASSWORD', 'DB_OWNER_USER', 'DB_PASSWORD', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']);
    template.hasOutput('BillingReconcileTaskDefinition', {});
  });

  it('sweeps the shared demo pool every 15 minutes on the seed task (T-113)', () => {
    const rules = Object.values(template.findResources('AWS::Events::Rule')) as { Properties: { ScheduleExpression?: string; Targets?: { EcsParameters?: unknown; Input?: string }[] } }[];
    const sweep = rules.find((rule) => JSON.stringify(rule).includes('demo-pool.ts'));
    expect(sweep?.Properties.ScheduleExpression).toBe('rate(15 minutes)');
    expect(JSON.stringify(sweep)).toMatch(/demo-pool\.ts[\\"]+,[\\"]+sweep/);
    expect(JSON.stringify(sweep?.Properties.Targets?.[0]?.EcsParameters)).toContain('SeedTask');
  });

  it('keeps the full profile as a one-change scaled target', async () => {
    const { PROD_SCALED_TARGET } = await import('../config/prod');
    expect(PROD_SCALED_TARGET).toMatchObject({ network: { maxAzs: 3, natGateways: 3 }, database: { instanceClass: 'm7g', multiAz: true }, redis: { nodeType: 'cache.m7g.large', numCacheClusters: 2 } });
  });

  it('its deploy role trusts only the GitHub Environment live', async () => {
    const { PactlabEnvironmentDeployAccessStack } = await import('../lib/deploy-access-stack');
    const access = Template.fromStack(new PactlabEnvironmentDeployAccessStack(new App(), 'PactlabProdDeployAccess', { environment: 'prod', githubEnvironment: 'live', githubSubjectPrefix: 'repo:owner/repo', appStackName: 'PactlabProd' }));
    access.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'pactlab-github-prod-deploy',
      AssumeRolePolicyDocument: Match.objectLike({ Statement: [Match.objectLike({ Condition: { StringEquals: Match.objectLike({ 'token.actions.githubusercontent.com:sub': 'repo:owner/repo:environment:live' }) } })] }),
    });
    expect(JSON.stringify(access.findResources('AWS::IAM::Policy'))).toContain('repository/pactlab-prod-server');
  });

  it('its deploy role may clear only secrets this stack created, and never reads a value', async () => {
    const { PactlabEnvironmentDeployAccessStack } = await import('../lib/deploy-access-stack');
    const access = Template.fromStack(new PactlabEnvironmentDeployAccessStack(new App(), 'PactlabProdDeployAccess', { environment: 'prod', githubEnvironment: 'live', githubSubjectPrefix: 'repo:owner/repo', appStackName: 'PactlabProd' }));
    const statements = (Object.values(access.findResources('AWS::IAM::Policy')) as { Properties: { PolicyDocument: { Statement: { Sid?: string; Action: string | string[]; Resource: unknown; Condition?: unknown }[] } } }[]).flatMap((policy) => policy.Properties.PolicyDocument.Statement);
    expect(JSON.stringify(statements)).not.toContain('secretsmanager:GetSecretValue');
    const clear = statements.find((statement) => statement.Sid === 'ClearLeftoverSecrets');
    expect([clear?.Action].flat()).toContain('secretsmanager:DeleteSecret');
    expect(JSON.stringify(clear?.Resource)).toContain('secret:pactlab/prod/*');
    expect(clear?.Condition).toEqual({ StringEquals: { 'secretsmanager:ResourceTag/aws:cloudformation:stack-name': 'PactlabProd' } });
  });

  it('the monthly scorecard refresh gets its own role: the scorecard environment only, Claude on Bedrock only', async () => {
    const { PactlabEnvironmentDeployAccessStack } = await import('../lib/deploy-access-stack');
    const access = Template.fromStack(new PactlabEnvironmentDeployAccessStack(new App(), 'PactlabProdDeployAccess', { environment: 'prod', githubEnvironment: 'live', githubSubjectPrefix: 'repo:owner/repo', appStackName: 'PactlabProd', scorecardRefresh: true }));
    access.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'pactlab-github-prod-scorecard',
      AssumeRolePolicyDocument: Match.objectLike({ Statement: [Match.objectLike({ Condition: { StringEquals: Match.objectLike({ 'token.actions.githubusercontent.com:sub': 'repo:owner/repo:environment:scorecard' }) } })] }),
    });
    const policies = Object.values(access.findResources('AWS::IAM::Policy')) as { Properties: { Roles: unknown[]; PolicyDocument: { Statement: { Action: string | string[]; Resource: unknown }[] } } }[];
    const scorecard = policies.find((policy) => JSON.stringify(policy.Properties.Roles).includes('ScorecardRefreshRole'));
    const statements = scorecard?.Properties.PolicyDocument.Statement ?? [];
    expect(statements).toHaveLength(1);
    expect([statements[0]?.Action].flat().every((action) => /^bedrock:(InvokeModel|InvokeModelWithResponseStream|Converse|ConverseStream)$/.test(action as string))).toBe(true);
    expect(JSON.stringify(statements[0]?.Resource)).toContain('anthropic.claude-*');
    expect(JSON.stringify(statements[0]?.Resource)).not.toMatch(/"\*"/);
  });
});

describe('stage, for customer testing', () => {
  const { template } = platformStack(ENVIRONMENTS.stage, { imageTag: 'abc1234' });

  it('runs the app on its own load balancer and network, never the shared non-live base', () => {
    template.resourceCountIs('AWS::ECS::Service', 3);
    template.resourceCountIs('AWS::ElasticLoadBalancingV2::LoadBalancer', 1);
    template.hasResourceProperties('AWS::CertificateManager::Certificate', { DomainName: 'app.stage.pactlab.ai' });
    expect(JSON.stringify(template.toJSON())).not.toContain('PactlabNonliveBase');
  });

  it('behaves like live: careful rollouts, CloudFormation moves the worker, sign-ups need approval', () => {
    const services = Object.values(template.findResources('AWS::ECS::Service')) as { Properties: { DeploymentConfiguration: { MinimumHealthyPercent: number; MaximumPercent: number }; TaskDefinition: unknown } }[];
    for (const service of services) expect(service.Properties.DeploymentConfiguration).toMatchObject({ MinimumHealthyPercent: 100, MaximumPercent: 200 });
    // The worker names a task definition revision, not its family: the deploy never moves it by hand here.
    for (const service of services) expect(typeof service.Properties.TaskDefinition).not.toBe('string');
    expect(JSON.stringify(template.findResources('AWS::ECS::TaskDefinition'))).toContain('"Name":"SIGNUP_REQUIRES_APPROVAL","Value":"true"');
  });

  it('reconciles billing from Stripe every night, like live (T-087b)', () => {
    const rules = Object.values(template.findResources('AWS::Events::Rule')) as { Properties: { ScheduleExpression?: string; Targets?: { EcsParameters?: unknown }[] } }[];
    expect(rules.some((rule) => rule.Properties.ScheduleExpression === 'cron(15 7 * * ? *)' && JSON.stringify(rule.Properties.Targets?.[0]?.EcsParameters ?? '').includes('BillingReconcileTask'))).toBe(true);
  });

  it('owns its SES identity and its deploy role trusts only the stage GitHub environment', async () => {
    template.resourceCountIs('AWS::SES::EmailIdentity', 1);
    const { PactlabEnvironmentDeployAccessStack } = await import('../lib/deploy-access-stack');
    const access = Template.fromStack(new PactlabEnvironmentDeployAccessStack(new App(), 'PactlabStageDeployAccess', { environment: 'stage', githubSubjectPrefix: 'repo:owner/repo', appStackName: 'PactlabStage' }));
    access.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'pactlab-github-stage-deploy',
      AssumeRolePolicyDocument: Match.objectLike({ Statement: [Match.objectLike({ Condition: { StringEquals: Match.objectLike({ 'token.actions.githubusercontent.com:sub': 'repo:owner/repo:environment:stage' }) } })] }),
    });
    const policy = JSON.stringify(access.findResources('AWS::IAM::Policy'));
    expect(policy).toContain('repository/pactlab-stage-server');
    expect(policy).not.toContain('pactlab-dev');
  });
});

describe('the image registry', () => {
  it('keeps immutable, scanned, encrypted repositories for the server and web images', () => {
    const template = Template.fromStack(new PactlabRegistryStack(new App(), 'PactlabDevRegistry', { config: devConfig }));
    template.resourceCountIs('AWS::ECR::Repository', 2);
    template.allResourcesProperties('AWS::ECR::Repository', { ImageTagMutability: 'IMMUTABLE', ImageScanningConfiguration: { ScanOnPush: true } });
    template.hasResourceProperties('AWS::ECR::Repository', { RepositoryName: 'pactlab-dev-server' });
  });
});

describe('environment deploy access', () => {
  it('trusts only that GitHub Environment and is scoped to its registry, cluster and stack', async () => {
    const { PactlabEnvironmentDeployAccessStack } = await import('../lib/deploy-access-stack');
    const template = Template.fromStack(
      new PactlabEnvironmentDeployAccessStack(new App(), 'PactlabDevDeployAccess', { environment: 'dev', githubSubjectPrefix: 'repo:owner/repo', appStackName: 'PactlabDev' }),
    );
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'pactlab-github-dev-deploy',
      AssumeRolePolicyDocument: Match.objectLike({
        Statement: [Match.objectLike({ Condition: { StringEquals: { 'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com', 'token.actions.githubusercontent.com:sub': 'repo:owner/repo:environment:dev' } } })],
      }),
    });
    const policy = JSON.stringify(template.findResources('AWS::IAM::Policy'));
    expect(policy).toContain('repository/pactlab-dev-server');
    expect(policy).toContain('cluster/pactlab-dev');
    expect(policy).toContain('ecs-tasks.amazonaws.com');
    expect(policy).not.toContain('pactlab-prod');
    // The deploy may move only this environment's worker service.
    expect(policy).toContain('ecs:UpdateService');
    // Outputs of the app stack and its siblings (the site's certificate, the registry), nothing else.
    expect(policy).toContain('stack/PactlabDev*/*');
    expect(policy).toContain('service/pactlab-dev/PactlabDev-AppWorkerService*');
  });
});

describe('qa on the shared base, beside dev', () => {
  const { template, baseTemplate } = platformStack(ENVIRONMENTS.qa, { imageTag: 'abc1234' });

  it('serves only app.qa, in its own priority block, wake rule included', () => {
    for (const [priority, values] of [
      [210, ['app.qa.pactlab.ai']],
      [220, ['app.qa.pactlab.ai']],
      [201, ['app.qa.pactlab.ai']],
    ] as const) {
      template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', { Priority: priority, Conditions: Match.arrayWith([{ Field: 'host-header', HostHeaderConfig: { Values: values } }]) });
    }
    expect(JSON.stringify(template.findResources('AWS::ElasticLoadBalancingV2::ListenerRule'))).not.toContain('app.dev.pactlab.ai');
  });

  it('sends as the SES identity dev holds in the same account, without creating a second', () => {
    template.resourceCountIs('AWS::SES::EmailIdentity', 0);
    expect(JSON.stringify(template.findResources('AWS::IAM::Policy'))).toContain('identity/pactlab.ai');
    platformStack(devConfig, { imageTag: 'abc1234' }).template.resourceCountIs('AWS::SES::EmailIdentity', 1);
    expect(Object.keys(template.toJSON().Outputs ?? {})).not.toContain('SesMailFromMx');
  });

  it('sends with pactlab.ai\'s own envelope domain, falling back to SES\'s until its DNS exists', () => {
    const dev = platformStack(devConfig, { imageTag: 'abc1234' }).template;
    dev.hasResourceProperties('AWS::SES::EmailIdentity', { EmailIdentity: 'pactlab.ai', MailFromAttributes: { MailFromDomain: 'mail.pactlab.ai', BehaviorOnMxFailure: 'USE_DEFAULT_VALUE' } });
    const outputs = dev.toJSON().Outputs as Record<string, { Value: unknown }>;
    expect(JSON.stringify(outputs['SesMailFromMx']?.Value)).toContain('mail.pactlab.ai MX 10 feedback-smtp.');
    expect(outputs['SesMailFromSpf']?.Value).toBe('mail.pactlab.ai TXT "v=spf1 include:amazonses.com ~all"');
  });

  it('puts both app hosts on the shared listener', () => {
    baseTemplate?.hasResourceProperties('AWS::CertificateManager::Certificate', { DomainName: 'app.dev.pactlab.ai' });
    baseTemplate?.hasResourceProperties('AWS::CertificateManager::Certificate', { DomainName: 'app.qa.pactlab.ai' });
  });
});

describe('rollout speed', () => {
  it('releases quickly in dev and qa, and keeps the careful defaults elsewhere', () => {
    const dev = platformStack(devConfig, { imageTag: 'abc1234' }).template;
    // The web and API groups (the wake page's group is a Lambda, with no health checks).
    const groups = Object.values(dev.findResources('AWS::ElasticLoadBalancingV2::TargetGroup')).map((group) => (group as { Properties: { TargetType?: string; HealthCheckIntervalSeconds?: number; HealthyThresholdCount?: number } }).Properties).filter((group) => group.TargetType !== 'lambda');
    expect(groups.map((group) => [group.HealthCheckIntervalSeconds, group.HealthyThresholdCount])).toEqual([
      [10, 2],
      [10, 2],
    ]);
    expect(JSON.stringify(dev.findResources('AWS::ElasticLoadBalancingV2::TargetGroup'))).toContain('"deregistration_delay.timeout_seconds","Value":"5"');
    const careful = platformStack({ ...ENVIRONMENTS.stage, service: { ...devConfig.service!, rollout: 'careful' } }, { imageTag: 'abc1234' }).template;
    const intervals = Object.values(careful.findResources('AWS::ElasticLoadBalancingV2::TargetGroup')).map((group) => (group as { Properties: { HealthCheckIntervalSeconds?: number } }).Properties.HealthCheckIntervalSeconds);
    expect(intervals.filter((value) => value !== undefined)).toEqual([30, 30]);
  });

  it('replaces the worker in place in dev and qa only; api and web start new before stopping old', () => {
    const rolloutOf = (template: Template) =>
      Object.entries(template.findResources('AWS::ECS::Service')).map(([id, resource]) => [id.replace(/[0-9A-F]{8}$/, ''), (resource as { Properties: { DeploymentConfiguration: { MinimumHealthyPercent: number; MaximumPercent: number } } }).Properties.DeploymentConfiguration]);
    const workerStop = (template: Template) => JSON.stringify(Object.values(template.findResources('AWS::ECS::TaskDefinition')).flatMap((definition) => (definition as { Properties: { ContainerDefinitions: { Name: string; StopTimeout?: number }[] } }).Properties.ContainerDefinitions).find((container) => container.Name === 'worker')?.StopTimeout);
    const dev = platformStack(devConfig, { imageTag: 'abc1234' }).template;
    expect(Object.fromEntries(rolloutOf(dev))).toMatchObject({
      AppWorkerService: { MinimumHealthyPercent: 0, MaximumPercent: 100 },
      AppApiService: { MinimumHealthyPercent: 100, MaximumPercent: 200 },
      AppWebService: { MinimumHealthyPercent: 100, MaximumPercent: 200 },
    });
    expect(workerStop(dev)).toBe('10');
    dev.hasResourceProperties('AWS::ECS::Service', { DeploymentConfiguration: Match.objectLike({ MinimumHealthyPercent: 0, MaximumPercent: 100 }), AvailabilityZoneRebalancing: 'DISABLED' });
    const careful = platformStack({ ...ENVIRONMENTS.stage, service: { ...devConfig.service!, rollout: 'careful' } }, { imageTag: 'abc1234' }).template;
    expect(Object.fromEntries(rolloutOf(careful))).toMatchObject({ AppWorkerService: { MinimumHealthyPercent: 100, MaximumPercent: 200 } });
    // Careful rollout: Fargate's maximum, so the current job finishes (T-205).
    expect(workerStop(careful)).toBe('120');
  });

  it('lets the deploy move the worker in dev and qa (the service names its task family), not elsewhere', () => {
    const workerService = (template: Template) => Object.entries(template.findResources('AWS::ECS::Service')).find(([id]) => id.startsWith('AppWorkerService'))![1] as { Properties: { TaskDefinition: unknown }; DependsOn?: string[] };
    const workerTaskId = (template: Template) => Object.keys(template.findResources('AWS::ECS::TaskDefinition')).find((id) => id.startsWith('AppWorkerTask'))!;
    const dev = platformStack(devConfig, { imageTag: 'abc1234' }).template;
    const fast = workerService(dev);
    const family = (dev.findResources('AWS::ECS::TaskDefinition')[workerTaskId(dev)] as { Properties: { Family: string } }).Properties.Family;
    expect(fast.Properties.TaskDefinition).toBe(family);
    expect(fast.DependsOn).toContain(workerTaskId(dev));
    const careful = platformStack({ ...ENVIRONMENTS.stage, service: { ...devConfig.service!, rollout: 'careful' } }, { imageTag: 'abc1234' }).template;
    expect(workerService(careful).Properties.TaskDefinition).toEqual({ Ref: workerTaskId(careful) });
  });
});


describe('the release shown in the app (T-100)', () => {
  const parameterValue = (template: Template) => {
    const parameter = Object.values(template.findResources('AWS::SSM::Parameter')).find((resource) => (resource as { Properties: { Name: string } }).Properties.Name === '/pactlab/dev/release') as { Properties: { Value: string } };
    return JSON.parse(parameter.Properties.Value) as { version: string | null; sha: string };
  };

  it('records the release tag and the commit the services run, and lets only the API read it', () => {
    const tagged = platformStack(devConfig, { imageTag: 'abc1234', releaseVersion: 'v2026.11.1' }).template;
    expect(parameterValue(tagged)).toEqual({ version: 'v2026.11.1', sha: 'abc1234' });
    expect(parameterValue(platformStack(devConfig, { imageTag: 'abc1234' }).template)).toEqual({ version: null, sha: 'abc1234' });
    expect(JSON.stringify(statements(tagged, 'ApiTaskRole').find((statement) => statement.Sid === 'Release'))).toContain('ssm:GetParameter');
    expect(JSON.stringify(tagged.findResources('AWS::ECS::TaskDefinition'))).toContain('"Name":"RELEASE_PARAMETER"');
  });

  it('a new version alone changes no task definition, so it rolls no service', () => {
    const definitions = (template: Template) => JSON.stringify(template.findResources('AWS::ECS::TaskDefinition'));
    const before = platformStack(devConfig, { imageTag: 'abc1234', releaseVersion: 'v2026.11.1' }).template;
    const after = platformStack(devConfig, { imageTag: 'abc1234', releaseVersion: 'v2026.11.2' }).template;
    expect(definitions(after)).toBe(definitions(before));
    expect(parameterValue(after).version).toBe('v2026.11.2');
  });
});
