import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { CAREFUL_DRAIN_SECONDS, devConfig, ENVIRONMENTS, ERROR_RATE_PERCENT, P95_LATENCY_SECONDS, WORKER_STOP_TIMEOUT_SECONDS } from '../config';
import { PactlabEnvironmentDeployAccessStack } from '../lib/deploy-access-stack';
import { PactlabRegistryStack } from '../lib/compute';
import { isContractMigration, migrationFolders, parseHistory, recordRelease, RELEASE_HISTORY_KEEP, rollbackPlan, type ReleaseRecord } from '../lib/release-history';
import { platformStack } from './helpers';

/** Hot deploys (T-205, ADR 0079). */
const root = resolve(import.meta.dirname, '../../..');
const workflow = (name: string) => readFileSync(join(root, '.github/workflows', name), 'utf8');
const live = platformStack(ENVIRONMENTS.prod, { imageTag: 'abc1234' }).template;

type Resource = { Properties: Record<string, unknown> };
const resources = (template: Template, type: string) => Object.entries(template.findResources(type)) as [string, Resource][];
const containers = (template: Template) =>
  resources(template, 'AWS::ECS::TaskDefinition').flatMap(([, r]) => r.Properties['ContainerDefinitions'] as { Name: string; Image: unknown; StopTimeout?: number }[]);

describe('automatic rollback on errors after a deploy', () => {
  it('has a 5xx-rate and a p95-latency alarm per web and API target group', () => {
    const alarms = resources(live, 'AWS::CloudWatch::Alarm').map(([, r]) => r.Properties);
    expect(alarms.map((a) => a['AlarmName']).sort()).toEqual(['pactlab-prod-api-5xx-rate', 'pactlab-prod-api-p95-latency', 'pactlab-prod-web-5xx-rate', 'pactlab-prod-web-p95-latency']);
    for (const alarm of alarms) {
      expect(alarm).toMatchObject({ EvaluationPeriods: 3, DatapointsToAlarm: 2, ComparisonOperator: 'GreaterThanThreshold', TreatMissingData: 'notBreaching' });
      const json = JSON.stringify(alarm['Metrics']);
      expect(json).toContain('TargetGroup');
      expect(json).toContain('requests >= ');
    }
    const byName = Object.fromEntries(alarms.map((a) => [a['AlarmName'], a]));
    expect(byName['pactlab-prod-api-5xx-rate']!['Threshold']).toBe(ERROR_RATE_PERCENT);
    expect(JSON.stringify(byName['pactlab-prod-api-5xx-rate']!['Metrics'])).toContain('HTTPCode_Target_5XX_Count');
    expect(byName['pactlab-prod-api-p95-latency']!['Threshold']).toBe(P95_LATENCY_SECONDS.api);
    expect(byName['pactlab-prod-web-p95-latency']!['Threshold']).toBe(P95_LATENCY_SECONDS.web);
    expect(JSON.stringify(byName['pactlab-prod-web-p95-latency']!['Metrics'])).toContain('p95');
  });

  it('web and API roll back on their own alarms; the worker has no traffic to alarm on', () => {
    const services = Object.fromEntries(resources(live, 'AWS::ECS::Service').map(([id, r]) => [id.replace(/[0-9A-F]{8}$/, ''), r.Properties]));
    expect(services['AppWebService']!['DeploymentConfiguration']).toMatchObject({
      DeploymentCircuitBreaker: { Enable: true, Rollback: true },
      Alarms: { Enable: true, Rollback: true, AlarmNames: ['pactlab-prod-web-5xx-rate', 'pactlab-prod-web-p95-latency'] },
    });
    expect(services['AppApiService']!['DeploymentConfiguration']).toMatchObject({
      Alarms: { Enable: true, Rollback: true, AlarmNames: ['pactlab-prod-api-5xx-rate', 'pactlab-prod-api-p95-latency'] },
    });
    expect((services['AppWorkerService']!['DeploymentConfiguration'] as { Alarms?: { Enable: boolean } }).Alarms?.Enable ?? false).toBe(false);
  });

  it('every environment with a service has them (dev and qa on the shared listener too)', () => {
    for (const config of [devConfig, ENVIRONMENTS.qa, ENVIRONMENTS.stage]) {
      const names = resources(platformStack(config, { imageTag: 'abc1234' }).template, 'AWS::CloudWatch::Alarm').map(([, r]) => r.Properties['AlarmName']);
      expect(names, config.name).toEqual(expect.arrayContaining([`pactlab-${config.name}-api-5xx-rate`, `pactlab-${config.name}-web-p95-latency`]));
    }
  });

  it('names its alarms and services for the deploy to watch', () => {
    live.hasOutput('DeploymentAlarms', { Value: 'pactlab-prod-web-5xx-rate,pactlab-prod-web-p95-latency,pactlab-prod-api-5xx-rate,pactlab-prod-api-p95-latency' });
    live.hasOutput('WebServiceName', Match.anyValue());
  });
});

describe('graceful drains', () => {
  it('drains the API (and web) for 60 seconds on live, with stopTimeout to match; the worker gets 120 seconds', () => {
    expect(CAREFUL_DRAIN_SECONDS).toBe(60);
    const delays = resources(live, 'AWS::ElasticLoadBalancingV2::TargetGroup').map(([, r]) => JSON.stringify(r.Properties['TargetGroupAttributes']));
    expect(delays.filter((d) => d.includes('"deregistration_delay.timeout_seconds","Value":"60"'))).toHaveLength(2);
    const stop = Object.fromEntries(containers(live).map((c) => [c.Name, c.StopTimeout]));
    expect(stop).toMatchObject({ api: 60, web: 60, worker: WORKER_STOP_TIMEOUT_SECONDS });
  });

  it('keeps dev and qa fast', () => {
    const dev = platformStack(devConfig, { imageTag: 'abc1234' }).template;
    expect(JSON.stringify(dev.findResources('AWS::ElasticLoadBalancingV2::TargetGroup'))).toContain('"deregistration_delay.timeout_seconds","Value":"5"');
    const stop = Object.fromEntries(containers(dev).map((c) => [c.Name, c.StopTimeout]));
    expect(stop['api']).toBeUndefined();
    expect(stop['worker']).toBe(10);
  });
});

describe('the web image keeps earlier releases’ page files', () => {
  it('expires the intermediate <tag>-build web images after a day', () => {
    const registry = Template.fromStack(new PactlabRegistryStack(new App(), 'R', { config: ENVIRONMENTS.prod }));
    expect(JSON.stringify(registry.findResources('AWS::ECR::Repository'))).toContain('*-build');
  });

  it('layers the previous image’s last three releases’ files in, never over the new build’s', () => {
    const work = mkdtempSync(join(tmpdir(), 'carry-'));
    const fake = join(work, 'images');
    const image = (name: string, files: Record<string, string>) => {
      for (const [path, body] of Object.entries(files)) {
        const full = join(fake, name.replace(/[/:]/g, '_'), path);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, body);
      }
    };
    const s = 'app/apps/web/.next/static';
    const r = 'app/apps/web/.next/static-releases';
    image('reg/pactlab-prod-web:new1-build', { [`${s}/chunks/new.js`]: 'new', [`${s}/build/_buildManifest.js`]: 'new manifest' });
    image('reg/pactlab-prod-web:prev1', {
      [`${s}/chunks/r1.js`]: '1', [`${s}/chunks/r2.js`]: '2', [`${s}/chunks/r3.js`]: '3', [`${s}/chunks/r4.js`]: '4', [`${s}/build/_buildManifest.js`]: 'old manifest',
      [`${r}/20261101000000-a.txt`]: 'chunks/r1.js\n', [`${r}/20261102000000-b.txt`]: 'chunks/r2.js\n../../etc/passwd\n',
      [`${r}/20261103000000-c.txt`]: 'chunks/r3.js\n', [`${r}/20261104000000-prev1.txt`]: 'chunks/r4.js\nbuild/_buildManifest.js\n',
    });
    const bin = join(work, 'bin');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'docker'),
      `#!/usr/bin/env bash
set -e
case "$1" in
  pull|rm) exit 0 ;;
  create) echo "\${@: -1}" | tr '/:' '__' ;;
  cp) id="\${2%%:/app*}"; path="app\${2#*:/app}"; [ -e "${fake}/$id/$path" ] || exit 1; cp -R "${fake}/$id/$path" "$3" ;;
  buildx) ctx="\${@: -1}"; cp -R "$ctx" "${work}/built"; echo "$@" > "${work}/build-args" ;;
esac
`,
    );
    chmodSync(join(bin, 'docker'), 0o755);
    const run = spawnSync('bash', [join(root, 'scripts/carry-web-static.sh'), 'reg', 'prod', 'new1', 'prev1'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env['PATH']}` } });
    expect(run.status, run.stderr).toBe(0);
    const built = join(work, 'built');
    const carried = readdirSync(join(built, 'carried/chunks')).sort();
    expect(carried).toEqual(['r2.js', 'r3.js', 'r4.js']);
    expect(existsSync(join(built, 'carried/build/_buildManifest.js'))).toBe(false);
    const lists = readdirSync(join(built, 'static-releases')).sort();
    expect(lists).toHaveLength(4);
    expect(lists.slice(0, 3)).toEqual(['20261102000000-b.txt', '20261103000000-c.txt', '20261104000000-prev1.txt']);
    expect(lists[3]).toMatch(/-new1\.txt$/);
    expect(readFileSync(join(built, 'Dockerfile'), 'utf8')).toContain('FROM reg/pactlab-prod-web:new1-build');
    expect(readFileSync(join(work, 'build-args'), 'utf8')).toContain('--tag reg/pactlab-prod-web:new1 --push');
  });

  it('pins Next.js’s deploymentId to the commit, and builds web as <tag>-build before the carry', () => {
    const deploy = workflow('deploy.yml');
    expect(deploy).toContain('echo "$TAG" > apps/web/.deployment-id');
    expect(deploy).toContain('web.tags=${{ steps.ecr.outputs.registry }}/pactlab-${{ env.ENV_NAME }}-web:${{ env.TAG }}-build');
    expect(deploy).toContain('scripts/carry-web-static.sh');
    expect(deploy.indexOf('Build and push images')).toBeLessThan(deploy.indexOf('Keep the previous releases'));
  });
});

const rec = (sha: string, over: Partial<ReleaseRecord> = {}): ReleaseRecord => ({
  sha,
  version: null,
  images: { web: sha, api: sha, worker: sha, tools: sha },
  migration: '20270212000000_clean_team_third_party_confirmations',
  at: '2026-11-30T10:00:00.000Z',
  run: null,
  via: 'deploy',
  ...over,
});

describe('one-command rollback, no rebuild', () => {
  const a = rec('aaaaaaa1', { version: 'v2026.11.3', images: { web: 'aaaaaaa0', api: 'aaaaaaa1', worker: 'aaaaaaa1', tools: 'aaaaaaa1' } });
  const b = rec('bbbbbbb2', { version: 'v2026.11.4' });
  const c = rec('ccccccc3');

  it('records every release newest first, keeps the last eight, and refuses a record without images', () => {
    let history: ReleaseRecord[] = [];
    for (let i = 0; i < 10; i += 1) history = recordRelease(history, rec(`${i}`.repeat(8)));
    expect(history).toHaveLength(RELEASE_HISTORY_KEEP);
    expect(history[0]!.sha).toBe('99999999');
    expect(() => recordRelease([], { ...rec('dddddddd'), images: { web: 'none', api: 'x', worker: 'x', tools: 'x' } })).toThrow();
    expect(parseHistory(JSON.stringify(history))).toHaveLength(RELEASE_HISTORY_KEEP);
    expect(parseHistory('not json')).toEqual([]);
    expect(parseHistory(JSON.stringify([{ sha: 'zz' }, b]))).toEqual([b]);
  });

  it('defaults to the previous successful release, and its context is that release’s image tags', () => {
    const plan = rollbackPlan({ env: 'prod', history: [c, b, a], addedMigrations: [] });
    expect(plan.kind).toBe('ok');
    if (plan.kind !== 'ok') return;
    expect(plan.target.sha).toBe('bbbbbbb2');
    expect(plan.context).toEqual([
      '-c pactlab:prod:imageTag=bbbbbbb2',
      '-c pactlab:prod:webImageTag=bbbbbbb2',
      '-c pactlab:prod:apiImageTag=bbbbbbb2',
      '-c pactlab:prod:workerImageTag=bbbbbbb2',
      '-c pactlab:prod:toolsImageTag=bbbbbbb2',
      '-c pactlab:prod:releaseVersion=v2026.11.4',
    ]);
  });

  it('takes a release tag or a commit, and skips a release that was itself rolled back', () => {
    const named = rollbackPlan({ env: 'prod', history: [c, b, a], wanted: 'v2026.11.3', addedMigrations: [] });
    expect(named.kind === 'ok' && named.target.images.web).toBe('aaaaaaa0');
    expect(rollbackPlan({ env: 'prod', history: [c, b, a], wanted: 'aaaaaaa', addedMigrations: [] }).kind).toBe('ok');
    // b was rolled back to a: the next default rollback skips b.
    const after = recordRelease([b, a], { ...a, via: 'rollback' });
    expect(after[1]).toMatchObject({ sha: 'bbbbbbb2', rolledBack: true });
    const next = rollbackPlan({ env: 'prod', history: [c, ...after], addedMigrations: [] });
    expect(next.kind === 'ok' && next.target.sha).toBe('aaaaaaa1');
  });

  it('refuses plainly when it cannot: nothing recorded, an unknown release, a contract migration in between', () => {
    expect(rollbackPlan({ env: 'prod', history: [], addedMigrations: [] })).toMatchObject({ kind: 'refused', message: expect.stringMatching(/No release is recorded/) });
    expect(rollbackPlan({ env: 'prod', history: [c], addedMigrations: [] })).toMatchObject({ kind: 'refused' });
    expect(rollbackPlan({ env: 'prod', history: [c, b], wanted: 'v2026.10.1', addedMigrations: [] })).toMatchObject({ kind: 'refused', message: expect.stringMatching(/not among/) });
    const refused = rollbackPlan({ env: 'prod', history: [c, b], addedMigrations: ['20270301000000_drop_old_columns__contract'] });
    expect(refused).toMatchObject({ kind: 'refused', message: expect.stringMatching(/contract migration ran since v2026\.11\.4.*20270301000000_drop_old_columns__contract/) });
    expect(rollbackPlan({ env: 'prod', history: [c, b], addedMigrations: ['20270301000000_reader_language'] }).kind).toBe('ok');
  });

  it('recognises contract migrations by name; none exist today', () => {
    expect(isContractMigration('20270301000000_old_status__contract')).toBe(true);
    expect(isContractMigration('packages/db/prisma/migrations/20270301000000_old_status__contract/')).toBe(true);
    expect(isContractMigration('20261219000200_contract_scrub')).toBe(false);
    expect(isContractMigration('20270301000000_terms_contract')).toBe(false);
    const folders = readdirSync(join(root, 'packages/db/prisma/migrations')).filter((name) => !name.endsWith('.toml'));
    expect(folders.length).toBeGreaterThan(10);
    expect(folders.filter(isContractMigration)).toEqual([]);
    expect(migrationFolders(['packages/db/prisma/migrations/20270301000000_x__contract/migration.sql', 'apps/api/x.ts'])).toEqual(['20270301000000_x__contract']);
  });

  it('a stack synthesized with the plan runs exactly the target’s images', () => {
    const plan = rollbackPlan({ env: 'prod', history: [c, b, a], wanted: 'v2026.11.3', addedMigrations: [] });
    if (plan.kind !== 'ok') throw new Error(plan.message);
    const context = Object.fromEntries(plan.context.map((flag) => flag.replace('-c pactlab:prod:', '').split('=') as [string, string]));
    const template = platformStack(ENVIRONMENTS.prod, {
      imageTag: context['imageTag']!,
      imageTags: { web: context['webImageTag']!, api: context['apiImageTag']!, worker: context['workerImageTag']!, tools: context['toolsImageTag']! },
      releaseVersion: context['releaseVersion']!,
    }).template;
    const images = JSON.stringify(Object.fromEntries(containers(template).map((c) => [c.Name, c.Image])));
    for (const [name, tag] of [['web', 'aaaaaaa0'], ['api', 'aaaaaaa1'], ['worker', 'aaaaaaa1'], ['migrate', 'aaaaaaa1-tools']] as const) {
      expect(JSON.stringify(Object.fromEntries(containers(template).map((c) => [c.Name, c.Image]))[name]), name).toContain(`:${tag}`);
    }
    expect(images).not.toContain('ccccccc3');
    expect(JSON.stringify(template.findResources('AWS::SSM::Parameter'))).toContain('v2026.11.3');
  });

  it('the CLI refuses a contract migration with a clear message and exit 3', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rb-'));
    writeFileSync(join(dir, 'history.json'), JSON.stringify([c, b]));
    writeFileSync(join(dir, 'added.txt'), '20270301000000_drop__contract\n');
    const tsx = join(import.meta.dirname, '../node_modules/.bin/tsx');
    const run = spawnSync(tsx, ['bin/releases.ts', 'rollback-plan', 'live', join(dir, 'history.json'), join(dir, 'added.txt')], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
    expect(run.status).toBe(3);
    expect(run.stderr).toMatch(/Refused: a contract migration ran since v2026\.11\.4/);
    writeFileSync(join(dir, 'added.txt'), '');
    const ok = spawnSync(tsx, ['bin/releases.ts', 'rollback-plan', 'live', join(dir, 'history.json'), join(dir, 'added.txt')], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' });
    expect(ok.status, ok.stderr).toBe(0);
    expect(JSON.parse(ok.stdout)).toMatchObject({ kind: 'ok', target: { sha: 'bbbbbbb2' } });
  });

  it('rollback.yml builds nothing, waits for the same approval as a deploy, and applies the plan’s context', () => {
    const rollback = workflow('rollback.yml');
    expect(rollback).not.toMatch(/bake-action|docker |buildx|setup-buildx|docker\/build/);
    expect(rollback).toContain('name: ${{ inputs.environment }}');
    expect(/options: \[([^\]]*)\]/.exec(rollback)![1]!.split(',').map((o) => o.trim())).toEqual(['dev', 'qa', 'stage', 'live']);
    expect(rollback).toContain('group: deploy-${{ inputs.environment }}');
    expect(rollback).toContain('role-to-assume: ${{ vars.AWS_DEPLOY_ROLE_ARN }}');
    expect(rollback).toContain('tsx bin/releases.ts');
    expect(rollback).toContain('rollback-plan "$ENV_NAME"');
    expect(rollback).toContain('$CDK deploy "$STACK" --require-approval never $ROLLBACK_CTX');
    expect(rollback).toContain('$CDK diff "$STACK" --method=template $ROLLBACK_CTX');
    expect(rollback).toContain('scripts/deploy-watch.sh wait');
    expect(rollback).toContain('scripts/record-release.sh');
    // The same CDK context as deploy.yml: never a different stack configuration by accident.
    const names = (text: string) => text.slice(text.indexOf('      - name: Names\n'), text.indexOf('\n\n', text.indexOf('      - name: Names\n')));
    expect(names(rollback)).toBe(names(workflow('deploy.yml')));
  });

  it('deploy.yml waits through the bake, records the release, and says which alarm rolled it back', () => {
    const deploy = workflow('deploy.yml');
    expect(deploy).toContain('scripts/deploy-watch.sh wait "$ENV_NAME" "$STACK"');
    expect(deploy).toContain('scripts/record-release.sh "$ENV_NAME" "$STACK"');
    expect(deploy).toMatch(/if: failure\(\)\n\s+run: scripts\/deploy-watch\.sh explain/);
    expect(readFileSync(join(root, 'scripts/deploy-watch.sh'), 'utf8')).toContain('Rolled back: alarm');
  });

  it('scripts/rollback.sh refuses anything but an environment, before calling GitHub', () => {
    const run = spawnSync('bash', [join(root, 'scripts/rollback.sh'), 'production'], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/usage: scripts\/rollback\.sh/);
  });

  it('the deploy role may read and write the release history and read alarms (Kumar runs scripts/deploy-access.sh live)', () => {
    const access = Template.fromStack(new PactlabEnvironmentDeployAccessStack(new App(), 'PactlabProdDeployAccess', { environment: 'prod', githubEnvironment: 'live', githubSubjectPrefix: 'repo:owner/repo', appStackName: 'PactlabProd' }));
    const statements = (Object.values(access.findResources('AWS::IAM::Policy')) as { Properties: { PolicyDocument: { Statement: { Sid?: string; Action: string | string[]; Resource: unknown }[] } } }[]).flatMap((p) => p.Properties.PolicyDocument.Statement);
    const sid = (name: string) => statements.find((s) => s.Sid === name);
    expect([sid('ReleaseHistory')?.Action].flat().sort()).toEqual(['ssm:GetParameter', 'ssm:PutParameter']);
    expect(JSON.stringify(sid('ReleaseHistory')?.Resource)).toContain('parameter/pactlab/prod/releases');
    expect(sid('ReadDeploymentAlarms')?.Action).toBe('cloudwatch:DescribeAlarms');
    expect(JSON.stringify(sid('PullPreviousWeb')?.Resource)).toContain('repository/pactlab-prod-web');
    expect(JSON.stringify(statements)).not.toContain('cloudwatch:PutMetricAlarm');
  });
});
