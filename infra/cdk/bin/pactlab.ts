import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { App } from 'aws-cdk-lib';
import { ENVIRONMENT_NAMES, ENVIRONMENTS, POWER_SHAPES, type EnvironmentName, type PowerShape } from '../config';
import { siteConfig } from '../config/site';
import { PactlabCostReadStack } from '../lib/cost-read-stack';
import { PactlabDeployAccessStack, PactlabEnvironmentDeployAccessStack } from '../lib/deploy-access-stack';
import { PactlabHomeAccessStack } from '../lib/home-access-stack';
import { PactlabRegistryStack } from '../lib/compute';
import { PactlabNonliveBaseStack } from '../lib/nonlive-base-stack';
import { PactlabPlatformStack } from '../lib/platform-stack';
import { assertTargetAccount } from '../lib/protection';
import { PactlabSiteStack } from '../lib/site-stack';

// One stack per environment from the same code; only config differs.
// Without `-c pactlab:<env>:account=<id>` stacks synthesize environment-agnostic
// (CI, local review). With it, the stack is bound to that account and region and
// synthesis fails closed if the active credentials resolve to another account.
const app = new App();
// The static site export (`pnpm --filter @pactlab/site build`); site stacks are skipped without it,
// so a plain synth (CI) does not depend on building the site.
const siteContent = fileURLToPath(new URL('../../../apps/site/out', import.meta.url));

// The shared non-live base (ADR 0019): dev and qa's network, NAT instance, load balancer and Redis, in the
// dev account. An environment on it is bound to the same account (its own context may only repeat it).
const sharedNames = ENVIRONMENT_NAMES.filter((name) => ENVIRONMENTS[name].shared);
// Each hibernatable environment's shape (ADR 0063): `-c pactlab:<env>:power=hibernated`, written by the env-power
// workflow and passed by every deploy (scripts/power-context.sh). Anything else is a mistake, so it fails.
const powerOf = (name: EnvironmentName): PowerShape => {
  const value = (app.node.tryGetContext(`pactlab:${name}:power`) as string | undefined) ?? 'awake';
  if (!(POWER_SHAPES as readonly string[]).includes(value)) throw new Error(`pactlab:${name}:power must be one of ${POWER_SHAPES.join(', ')}`);
  return value as PowerShape;
};
// The base sleeps only when every environment on it is asleep.
const basePower: PowerShape = sharedNames.length > 0 && sharedNames.every((name) => powerOf(name) === 'hibernated') ? 'hibernated' : 'awake';
// Whichever shared environment is being deployed names the account (dev's, today; qa's is the same account).
const baseAccount = sharedNames.map((name) => app.node.tryGetContext(`pactlab:${name}:account`) as string | undefined).find(Boolean);
assertTargetAccount('nonlive-base', baseAccount, baseAccount ? process.env['CDK_DEFAULT_ACCOUNT'] : undefined);
const baseEnv = baseAccount ? { env: { account: baseAccount, region: ENVIRONMENTS.dev.region } } : {};
const sharedBase = sharedNames.length
  ? new PactlabNonliveBaseStack(app, 'PactlabNonliveBase', {
      hosts: sharedNames.flatMap((name) => (ENVIRONMENTS[name].service ? [ENVIRONMENTS[name].service.domain] : [])),
      power: basePower,
      ...baseEnv,
    })
  : undefined;

// Live's account, whose API reads the other environments' power state (ADR 0063): `-c pactlab:powerRead:liveAccount=<id>`.
const powerReadAccount = app.node.tryGetContext('pactlab:powerRead:liveAccount') as string | undefined;
for (const name of ENVIRONMENT_NAMES) {
  const config = ENVIRONMENTS[name];
  const own = app.node.tryGetContext(`pactlab:${name}:account`) as string | undefined;
  if (config.shared && own && baseAccount && own !== baseAccount) throw new Error(`${name} runs on the shared base in ${baseAccount}; it cannot be bound to ${own}`);
  const declared = own ?? (config.shared ? baseAccount : undefined);
  assertTargetAccount(name, declared, declared ? process.env['CDK_DEFAULT_ACCOUNT'] : undefined);
  const stackId = `Pactlab${name.charAt(0).toUpperCase()}${name.slice(1)}`;
  const env = declared ? { env: { account: declared, region: config.region } } : {};
  // A deployable environment runs images by commit SHA. Binding to an account to deploy it requires the tag;
  // environment-agnostic synthesis (CI, review) uses a placeholder.
  const imageTag = app.node.tryGetContext(`pactlab:${name}:imageTag`) as string | undefined;
  // Bound to an account without a tag, the application stack is left out (so it cannot be deployed by mistake
  // with no image); its registry and deploy access can still be deployed first.
  // An environment bound only through the shared base (its neighbour is the one being deployed) is still synthesized,
  // so the base keeps the exports that environment's deployed stack uses; it is never the stack being deployed.
  const withoutApp = Boolean(config.service && own && !imageTag);
  if (config.service) new PactlabRegistryStack(app, `${stackId}Registry`, { config, ...env });
  if (config.service) {
    // An account that already holds GitHub's OIDC provider (PactLab Dev holds the site's) reuses it:
    // `-c pactlab:<env>:githubOidc=existing`.
    const reuseOidc = app.node.tryGetContext(`pactlab:${name}:githubOidc`) === 'existing';
    const existingOidcProviderArn = reuseOidc && declared ? `arn:aws:iam::${declared}:oidc-provider/token.actions.githubusercontent.com` : undefined;
    new PactlabEnvironmentDeployAccessStack(app, `${stackId}DeployAccess`, {
      environment: name,
      githubSubjectPrefix: siteConfig.githubSubjectPrefix,
      appStackName: stackId,
      // Live deploys from the GitHub Environment `live`; its AWS resources keep the CDK name `prod`.
      ...(name === 'prod' ? { githubEnvironment: 'live', scorecardRefresh: true } : {}),
      ...(existingOidcProviderArn ? { existingOidcProviderArn } : {}),
      // Hibernation (ADR 0063): the env-power workflows' role, and read access for live's Hosting cost page.
      ...(config.hibernate ? { hibernate: true } : {}),
      ...(config.hibernate && powerReadAccount ? { powerReadAccount } : {}),
      ...env,
    });
  }
  // During a release the services may stay on the running tag (or `none` on a first deploy) while migrations run.
  const serviceImageTag = app.node.tryGetContext(`pactlab:${name}:serviceImageTag`) as string | undefined;
  // The release tag of the commit the services run (T-100), shown in the app.
  const releaseVersion = app.node.tryGetContext(`pactlab:${name}:releaseVersion`) as string | undefined;
  // Unchanged services stay on the tag they run: `-c pactlab:<env>:webImageTag=<sha>` (also api, worker, tools).
  const imageTags = Object.fromEntries(
    (['web', 'api', 'worker', 'tools'] as const).flatMap((image) => {
      const tag = app.node.tryGetContext(`pactlab:${name}:${image}ImageTag`) as string | undefined;
      return tag ? [[image, tag]] : [];
    }),
  );
  // Hibernation (ADR 0063): the shape, the snapshot a restored database came from, and the sleep page's certificate.
  const databaseSource = app.node.tryGetContext(`pactlab:${name}:databaseSource`) as string | undefined;
  const sleepCertificateArn = app.node.tryGetContext(`pactlab:${name}:sleepCertificateArn`) as string | undefined;
  if (!withoutApp) {
    new PactlabPlatformStack(app, stackId, {
      config,
      power: powerOf(name),
      ...(databaseSource ? { databaseSource } : {}),
      ...(sleepCertificateArn ? { sleepCertificateArn } : {}),
      ...(imageTag ? { imageTag } : {}),
      ...(serviceImageTag ? { serviceImageTag } : {}),
      ...(Object.keys(imageTags).length ? { imageTags } : {}),
      ...(releaseVersion && /^v\d{4}\.\d{2}\.\d+$/.test(releaseVersion) ? { releaseVersion } : {}),
      ...(config.shared && sharedBase ? { sharedBase } : {}),
      ...env,
    });
  }
  // The environment's copy of the site, published by deploy.yml after it builds apps/site for this environment.
  if (config.site && existsSync(siteContent)) {
    const certificateArn = app.node.tryGetContext(`pactlab:${name}:siteCertificateArn`) as string | undefined;
    new PactlabSiteStack(app, `${stackId}Site`, {
      config: siteConfig,
      contentDir: siteContent,
      environment: { name, domain: config.site.domain, indexing: config.site.indexing, ...(certificateArn ? { certificateArn } : {}) },
      ...env,
    });
  }
}
// The public site (ADR 0003): one instance, its own account context.
const siteAccount = app.node.tryGetContext('pactlab:site:account') as string | undefined;
assertTargetAccount('site', siteAccount, siteAccount ? process.env['CDK_DEFAULT_ACCOUNT'] : undefined);
const siteEnv = siteAccount ? { env: { account: siteAccount, region: siteConfig.region } } : {};
new PactlabDeployAccessStack(app, 'PactlabDeployAccess', { config: siteConfig, ...siteEnv });
// Needs the static export (`pnpm --filter @pactlab/site build`); skipped otherwise so
// a plain synth (CI) does not depend on building the site.
if (existsSync(siteContent)) {
  new PactlabSiteStack(app, 'PactlabSite', { config: siteConfig, contentDir: siteContent, ...siteEnv });
}

// The home box's thin AWS layer (T-190): Bedrock, SES and S3 for the home dev, qa and stage, in the stage account
// only (`-c pactlab:home:account=<stage account id>`). Never live's account.
const homeAccount = app.node.tryGetContext('pactlab:home:account') as string | undefined;
if (homeAccount) {
  const liveAccountId = app.node.tryGetContext('pactlab:prod:account') as string | undefined;
  if (homeAccount === liveAccountId) throw new Error('The home access stack is never deployed to the live account');
  assertTargetAccount('home-access', homeAccount, process.env['CDK_DEFAULT_ACCOUNT']);
  new PactlabHomeAccessStack(app, 'PactlabHomeAccess', {
    emailIdentityDomain: ENVIRONMENTS.stage.service?.email.identityDomain ?? 'pactlab.ai',
    env: { account: homeAccount, region: ENVIRONMENTS.stage.region },
  });
}

app.synth();

// Hosting cost: the read-only Cost Explorer role in the payer account, only when both accounts are named.
const payerAccount = app.node.tryGetContext('pactlab:cost:payerAccount') as string | undefined;
const liveAccount = app.node.tryGetContext('pactlab:cost:liveAccount') as string | undefined;
if (payerAccount && liveAccount) {
  assertTargetAccount('cost-read', payerAccount, process.env['CDK_DEFAULT_ACCOUNT']);
  new PactlabCostReadStack(app, 'PactlabCostRead', { liveAccountId: liveAccount, env: { account: payerAccount, region: 'us-east-1' } });
}
