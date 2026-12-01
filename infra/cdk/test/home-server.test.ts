import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { HOME_ENVIRONMENTS, PactlabHomeAccessStack } from '../lib/home-access-stack';

/** The home box (T-190, docs/runbooks/home-server.md): CI on self-hosted runners, dev/qa/stage at home, live on AWS. */
const root = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const workflow = (name: string) => read(`.github/workflows/${name}`);
const runsOn = (text: string) => [...text.matchAll(/^\s+runs-on: (.+)$/gm)].map((match) => match[1]!.trim());
const HOME_RUNNER = `\${{ fromJSON(vars.PACTLAB_CI_RUNNER || '"ubuntu-latest"') }}`;

describe('CI on the home runners', () => {
  // perf.yml: the nightly large-data benchmark (T-204) runs on the home box too.
  const moved = ['ci.yml', 'e2e-full.yml', 'integration-live.yml', 'perf.yml'];

  it('the heavy workflows run where PACTLAB_CI_RUNNER says, GitHub-hosted until it is set', () => {
    for (const name of moved) {
      const jobs = runsOn(workflow(name));
      expect(jobs.length, name).toBeGreaterThan(0);
      for (const job of jobs) expect(job, name).toBe(HOME_RUNNER);
    }
  });

  it('every other workflow stays on GitHub-hosted runners (they touch AWS, or need macOS and Windows)', () => {
    const others = readdirSync(join(root, '.github/workflows')).filter((name) => name.endsWith('.yml') && !moved.includes(name));
    expect(others).toEqual(expect.arrayContaining(['deploy.yml', 'site.yml', 'release.yml', 'env-power.yml', 'env-power-idle.yml', 'wake.yml']));
    for (const name of others) {
      const text = workflow(name);
      expect(text, name).not.toMatch(/self-hosted|pactlab-home|PACTLAB_CI_RUNNER/);
    }
  });

  it('three jobs on one box never collide: no fixed host port for a service, and per-runner e2e ports', () => {
    for (const name of moved) {
      const text = workflow(name);
      expect(text, name).not.toMatch(/-\s+\d+:\d+\s*$/m);
      expect(text, name).not.toMatch(/localhost:(5432|6379)/);
    }
    const register = read('scripts/home-server/register-runners.sh');
    expect(register).toContain('E2E_WEB_PORT=$((3400 + 10 * n))');
    expect(register).toContain('E2E_API_PORT=$((4400 + 10 * n))');
  });

  it('Playwright installs system packages only on GitHub-hosted runners (the box has them, and no sudo)', () => {
    for (const name of ['ci.yml', 'e2e-full.yml']) {
      for (const line of workflow(name).split('\n').filter((l) => l.includes('playwright install'))) {
        expect(line).toContain(`\${{ runner.environment == 'github-hosted' && '--with-deps' || '' }}`);
      }
    }
  });
});

describe('the box scripts', () => {
  const lib = join(root, 'scripts/home-server/lib.sh');
  const bash = (script: string, path = '/usr/bin:/bin') => spawnSync('bash', ['-c', `. "${lib}"; ${script}`], { encoding: 'utf8', env: { PATH: path } });

  it('every script parses', () => {
    for (const name of readdirSync(join(root, 'scripts/home-server'))) {
      const run = spawnSync('bash', ['-n', join(root, 'scripts/home-server', name)], { encoding: 'utf8' });
      expect(run.status, `${name}: ${run.stderr}`).toBe(0);
    }
  });

  it('refuses live everywhere: the box holds dev, qa and stage only', () => {
    for (const environment of ['live', 'prod', 'production']) {
      const run = bash(`home_environment ${environment}`);
      expect(run.status).not.toBe(0);
      expect(run.stderr).toMatch(/Live stays on AWS/);
    }
    for (const environment of ['dev', 'qa', 'stage']) expect(bash(`home_environment ${environment}`).status).toBe(0);
  });

  it('attaches no runner unless GitHub says the repository is private', () => {
    const fake = (answer: string) => {
      const bin = mkdtempSync(join(tmpdir(), 'home-gh-'));
      writeFileSync(join(bin, 'gh'), `#!/usr/bin/env bash\necho ${answer}\n`);
      chmodSync(join(bin, 'gh'), 0o755);
      return `${bin}:/usr/bin:/bin`;
    };
    const publicRepo = bash('require_private_repository', fake('false'));
    expect(publicRepo.status).not.toBe(0);
    expect(publicRepo.stderr).toMatch(/is public/);
    expect(bash('require_private_repository', fake('true')).status).toBe(0);
    expect(read('scripts/home-server/register-runners.sh')).toMatch(/require_private_repository[\s\S]*config\.sh/);
  });

  it('keeps CI and the environments apart: rootless Docker per user, nobody in the docker group', () => {
    const provision = read('scripts/home-server/provision.sh');
    expect(provision).toContain('systemctl disable --now docker.service docker.socket');
    expect(provision).toContain('dockerd-rootless-setuptool.sh install');
    expect(provision).toMatch(/for group in sudo docker; do gpasswd --delete/);
    expect(provision).toContain('chmod 700 "/home/$user"');
    expect(provision).toContain('ufw --force default deny incoming');
  });
});

describe('the home environment stacks', () => {
  const env = read('infra/home-server/compose/env.yml');
  const edge = read('infra/home-server/compose/edge.yml');
  const hosts = HOME_ENVIRONMENTS.map((name) => `app.${name}.pactlab.ai`);

  it('publish no port on the box: the tunnel is the only way in', () => {
    for (const text of [env, edge]) expect(text).not.toMatch(/^\s+ports:/m);
  });

  it('keep Postgres and Redis on a network with no route out', () => {
    expect(env).toMatch(/\n {2}data:\n {4}internal: true/);
    for (const service of ['postgres', 'redis']) {
      const block = env.slice(env.indexOf(`\n  ${service}:`), env.indexOf('\n\n', env.indexOf(`\n  ${service}:`)));
      expect(block, service).toContain('networks: [data]');
    }
  });

  it('route exactly dev, qa and stage, never a live host', () => {
    const tunnel = read('infra/home-server/cloudflared/config.yml');
    const caddy = read('infra/home-server/caddy/Caddyfile');
    expect([...tunnel.matchAll(/hostname: (\S+)/g)].map((match) => match[1])).toEqual(hosts);
    expect(tunnel.trimEnd().endsWith('- service: http_status:404')).toBe(true);
    for (const host of hosts) expect(caddy).toContain(`http://${host}, https://${host}`);
    for (const text of [tunnel, caddy, env, edge]) expect(text).not.toMatch(/\bapp\.pactlab\.ai\b/);
  });

  it('commit settings only: no secret value, and no production profile, in the repository', () => {
    for (const name of HOME_ENVIRONMENTS) {
      const settings = read(`infra/home-server/env/${name}.env`);
      expect(settings).toContain(`PACTLAB_HOST=app.${name}.pactlab.ai`);
      expect(settings).not.toMatch(/^(AWS_(ACCESS|SECRET|SESSION)|DB_|AUTH_TOKEN|DOCUMENT_BUCKET|DOCUMENT_KMS|[A-Z_]*(SECRET|PASSWORD|API_KEY|TOKEN))/m);
      expect(settings).not.toMatch(/prod/i);
    }
    const example = read('infra/home-server/env/secrets.env.example');
    for (const line of example.split('\n').filter((l) => l && !l.startsWith('#'))) expect(line).toMatch(/^[A-Z0-9_]+=$/);
  });
});

describe('the thin AWS layer (stage account)', () => {
  const template = Template.fromStack(new PactlabHomeAccessStack(new App(), 'PactlabHomeAccess', { emailIdentityDomain: 'pactlab.ai', env: { account: '333333333333', region: 'us-east-2' } }));
  type Statement = { Sid: string; Action: string | string[]; Resource: unknown };
  const policies = Object.values(template.findResources('AWS::IAM::Policy')) as { Properties: { Users: { Ref: string }[]; PolicyDocument: { Statement: Statement[] } } }[];

  it('one user per home environment, and no access key in the template (Kumar creates keys straight onto the box)', () => {
    const users = Object.values(template.findResources('AWS::IAM::User')).map((user) => (user as { Properties: { UserName: string } }).Properties.UserName);
    expect(users.sort()).toEqual(['pactlab-home-dev', 'pactlab-home-qa', 'pactlab-home-stage']);
    expect(Object.keys(template.findResources('AWS::IAM::AccessKey'))).toHaveLength(0);
    template.resourceCountIs('AWS::S3::Bucket', 3);
    template.resourceCountIs('AWS::KMS::Key', 3);
  });

  it('each may use only its own bucket and key, Claude on Bedrock and SES as the stage identity', () => {
    expect(policies).toHaveLength(3);
    for (const policy of policies) {
      const statements = policy.Properties.PolicyDocument.Statement;
      expect(statements.map((statement) => statement.Sid)).toEqual(['Documents', 'DocumentsList', 'DocumentsKey', 'Bedrock', 'Email']);
      const actions = statements.flatMap((statement) => [statement.Action].flat());
      for (const action of actions) expect(action).toMatch(/^(s3:(Get|Put|Delete)Object|s3:ListBucket|kms:(Encrypt|Decrypt|GenerateDataKey)|bedrock:(InvokeModel|InvokeModelWithResponseStream|Converse|ConverseStream)|ses:Send(Raw)?Email)$/);
      const resources = JSON.stringify(statements.map((statement) => statement.Resource));
      expect(resources).not.toMatch(/"\*"/);
      expect(resources).toContain('foundation-model/anthropic.claude-*');
      expect(resources).toContain(':identity/pactlab.ai');
    }
    // No user reaches another environment's bucket or key.
    const refs = policies.map((policy) => JSON.stringify(policy.Properties.PolicyDocument.Statement.slice(0, 3)));
    for (const [i, name] of HOME_ENVIRONMENTS.entries()) {
      const own = refs.find((text) => text.includes(`${name}Documents`) && text.includes(`${name}DocumentsKey`));
      expect(own, name).toBeDefined();
      for (const other of HOME_ENVIRONMENTS.filter((_, j) => j !== i)) expect(own).not.toContain(`"${other}Documents`);
    }
  });

  it('keeps the documents when the stack goes', () => {
    for (const resource of [...Object.values(template.findResources('AWS::S3::Bucket')), ...Object.values(template.findResources('AWS::KMS::Key'))]) {
      expect((resource as { DeletionPolicy: string }).DeletionPolicy).toBe('Retain');
    }
  });
});
