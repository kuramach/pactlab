import { readFileSync } from 'node:fs';
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { devConfig, prodConfig } from '../config';
import { companySsoFromContext } from '../lib/company-sso';
import { PactlabPlatformStack } from '../lib/platform-stack';

// Company SSO on live (T-104): off until the GitHub Environment names the tenant; all or nothing.
const TENANT = {
  'pactlab:prod:auth0Domain': 'pactlab.us.auth0.com',
  'pactlab:prod:auth0ClientId': 'AbCdEf0123456789AbCdEf0123456789',
  'pactlab:prod:auth0Audience': 'https://pactlab-api',
};
type Container = { Name: string; Environment?: { Name: string; Value: unknown }[]; Secrets?: { Name: string; ValueFrom: unknown }[] };

const live = (context: Record<string, string>) => Template.fromStack(new PactlabPlatformStack(new App({ context }), 'PactlabProd', { config: prodConfig, imageTag: 'abc1234' }));
const container = (template: Template, name: string): Container =>
  Object.values(template.findResources('AWS::ECS::TaskDefinition'))
    .flatMap((definition) => (definition as { Properties: { ContainerDefinitions: Container[] } }).Properties.ContainerDefinitions)
    .find((entry) => entry.Name === name)!;
const names = (entries: readonly { Name: string }[] | undefined) => (entries ?? []).map((entry) => entry.Name);
const auth0Names = (entries: readonly { Name: string }[] | undefined) => names(entries).filter((name) => name.startsWith('AUTH0_'));

describe('company SSO on live (T-104)', () => {
  it('none set: email-code only, exactly as before, with the secret waiting `unset`', () => {
    const template = live({});
    for (const name of ['web', 'api', 'seed']) {
      expect(auth0Names(container(template, name).Environment)).toEqual([]);
      expect(auth0Names(container(template, name).Secrets)).toEqual([]);
    }
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: 'pactlab/prod/auth0/web',
      SecretString: JSON.stringify({ clientSecret: 'unset', sessionSecret: 'unset' }),
    });
  });

  it('blank variables (an empty GitHub variable) count as not set', () => {
    const template = live({ 'pactlab:prod:auth0Domain': '', 'pactlab:prod:auth0ClientId': ' ', 'pactlab:prod:auth0Audience': '' });
    expect(auth0Names(container(template, 'web').Environment)).toEqual([]);
  });

  it('all set: the web signs in through the tenant (secrets from Secrets Manager) and the API verifies its tokens', () => {
    const template = live(TENANT);
    const web = container(template, 'web');
    expect(web.Environment).toEqual(
      expect.arrayContaining([
        { Name: 'AUTH0_DOMAIN', Value: 'pactlab.us.auth0.com' },
        { Name: 'AUTH0_CLIENT_ID', Value: TENANT['pactlab:prod:auth0ClientId'] },
        { Name: 'AUTH0_AUDIENCE', Value: 'https://pactlab-api' },
        { Name: 'APP_BASE_URL', Value: 'https://app.pactlab.ai' },
      ]),
    );
    expect(names(web.Secrets).sort()).toEqual(['AUTH0_CLIENT_SECRET', 'AUTH0_SECRET']);
    // The secrets are never in the template as values: only references to the secret's fields.
    expect(JSON.stringify(web.Secrets)).toContain(':clientSecret::');
    expect(JSON.stringify(web.Secrets)).toContain(':sessionSecret::');
    expect(auth0Names(web.Environment)).not.toContain('AUTH0_CLIENT_SECRET');
    const api = container(template, 'api');
    expect(api.Environment).toEqual(expect.arrayContaining([{ Name: 'AUTH0_DOMAIN', Value: 'pactlab.us.auth0.com' }, { Name: 'AUTH0_AUDIENCE', Value: 'https://pactlab-api' }]));
    // The API never holds the web client's secret or session key.
    expect(auth0Names(api.Secrets)).toEqual([]);
  });

  it('some but not all: synthesis stops, naming what is missing', () => {
    const { 'pactlab:prod:auth0ClientId': _clientId, ...partial } = TENANT;
    expect(() => live(partial)).toThrow(/half-configured for prod: AUTH0_CLIENT_ID \(pactlab:prod:auth0ClientId\) missing/);
  });

  it('a malformed value fails closed', () => {
    expect(() => live({ ...TENANT, 'pactlab:prod:auth0Domain': 'https://pactlab.us.auth0.com' })).toThrow(/without a scheme/);
    expect(() => live({ ...TENANT, 'pactlab:prod:auth0Audience': 'pactlab-api' })).toThrow(/AUTH0_AUDIENCE/);
    expect(() => live({ ...TENANT, 'pactlab:prod:auth0ClientId': 'has spaces in it' })).toThrow(/AUTH0_CLIENT_ID/);
  });

  it('is offered on live only: a tenant named for another environment is refused', () => {
    expect(devConfig.service?.companySso).toBeUndefined();
    const context: Record<string, string> = { 'pactlab:dev:auth0Domain': 'x.us.auth0.com', 'pactlab:dev:auth0ClientId': 'AbCdEf0123456789', 'pactlab:dev:auth0Audience': 'https://pactlab-api' };
    expect(() => companySsoFromContext(devConfig, (key) => context[key])).toThrow(/not offered in dev/);
    expect(companySsoFromContext(devConfig, () => undefined)).toBeNull();
  });

  it('the deploy workflow passes the live GitHub Environment’s three variables as context', () => {
    const workflow = readFileSync(new URL('../../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
    for (const [variable, key] of [
      ['AUTH0_DOMAIN', 'auth0Domain'],
      ['AUTH0_CLIENT_ID', 'auth0ClientId'],
      ['AUTH0_AUDIENCE', 'auth0Audience'],
    ]) {
      expect(workflow).toContain(`vars.${variable}`);
      expect(workflow).toContain(`pactlab:\${ENV_NAME}:${key}=`);
    }
  });

  it('the setup script asks for the secret hidden, never prints a secret, and writes what the deploy reads', () => {
    const script = readFileSync(new URL('../../../scripts/auth0-live-setup.sh', import.meta.url), 'utf8');
    expect(script).toContain('read -rs CLIENT_SECRET');
    expect(script).toContain('openssl rand -hex 32');
    // Secrets reach the AWS CLI on stdin only; the one line that names them is the printf into that pipe.
    const naming = script.split('\n').filter((line) => /\$\{?(CLIENT_SECRET|SESSION_SECRET)\}?/.test(line) && !/^\s*#/.test(line));
    for (const line of naming) expect(line).not.toMatch(/\b(echo|cat)\b[^|]*\$\{?(CLIENT_SECRET|SESSION_SECRET)\}?[^#]*$/);
    expect(script).toContain('--secret-string file:///dev/stdin');
    expect(script).toContain('SECRET=pactlab/prod/auth0/web');
    expect(script).not.toMatch(/^\s*set -[a-z]*x/m);
    for (const variable of ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_AUDIENCE']) expect(script).toContain(`gh variable set ${variable} --env "$GH_ENV"`);
    expect(script).toContain('GH_ENV=live');
    expect(script).toContain('AUDIENCE=https://pactlab-api');
    expect(script).toContain('${APP}/auth/callback');
  });
});
