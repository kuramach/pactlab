import { createRequire } from 'node:module';
import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { devConfig, ENVIRONMENTS, ENVIRONMENT_NAMES } from '../config';
import { NEVER_MATCHING_PATH } from '../lib/idle-pause';
import { platformStack } from './helpers';

const require = createRequire(import.meta.url);
type Steps = Record<string, () => Promise<Record<string, unknown>>>;
const { makeSteps, NEVER, EVERYTHING } = require('../lambda/power/index.js') as { makeSteps: (aws: object, env: object) => Steps; NEVER: string; EVERYTHING: string };
const { makeHandler, estimate } = require('../lambda/wake-page/index.js') as {
  makeHandler: (deps: object) => (event: { httpMethod: string }) => Promise<{ statusCode: number; body: string; headers: Record<string, string> }>;
  estimate: (progress: { startedAt: number; state: string; pastSeconds: number[] } | null, now: number) => { elapsed: number; phase: number; leftMinutes: number; basis: string } | null;
};

describe('only production runs all the time (ADR 0019)', () => {
  it('pauses every environment but production after an hour idle', () => {
    for (const name of ENVIRONMENT_NAMES) {
      if (name === 'prod') expect(ENVIRONMENTS[name].idlePause, name).toBeUndefined();
      else expect(ENVIRONMENTS[name].idlePause, name).toEqual({ idleMinutes: 60 });
    }
  });

  const template = platformStack(devConfig, { imageTag: 'abc1234' }).template;

  // The only alarms are the deployment alarms (T-205); idleness is the 5-minute check, never an alarm.
  const idleAlarms = (t: typeof template) => Object.values(t.findResources('AWS::CloudWatch::Alarm')).filter((a) => !/-(5xx-rate|p95-latency)$/.test(String((a as { Properties: { AlarmName?: string } }).Properties.AlarmName)));

  it('checks every 5 minutes for an hour without API requests, and keeps a paused database stopped daily', () => {
    expect(idleAlarms(template)).toHaveLength(0);
    template.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'rate(5 minutes)', Targets: [Match.objectLike({ Input: JSON.stringify({ step: 'checkIdle' }) })] });
    template.hasResourceProperties('AWS::Events::Rule', { ScheduleExpression: 'rate(1 day)', Targets: [Match.objectLike({ Input: JSON.stringify({ step: 'keepStopped' }) })] });
    template.resourceCountIs('AWS::StepFunctions::StateMachine', 1);
    template.hasResourceProperties('AWS::StepFunctions::StateMachine', { StateMachineName: 'pactlab-dev-wake' });
    // A failed wake is caught and paused again.
    const machine = JSON.stringify(template.findResources('AWS::StepFunctions::StateMachine'));
    expect(machine).toContain('abortWake');
    expect(machine).toContain('States.ALL');
    template.hasResourceProperties('AWS::SSM::Parameter', { Name: '/pactlab/dev/power', Value: 'awake' });
    template.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: Match.objectLike({ IDLE_MINUTES: '60' }) } });
  });

  it('puts the wake page first, on a path nothing uses until the environment pauses', () => {
    // On the shared listener: first in dev's block, and only for dev's host, so pausing dev never touches qa.
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::ListenerRule', {
      Priority: 101,
      Conditions: [
        { Field: 'host-header', HostHeaderConfig: { Values: ['app.dev.pactlab.ai'] } },
        { Field: 'path-pattern', PathPatternConfig: { Values: [NEVER_MATCHING_PATH] } },
      ],
    });
    template.hasResourceProperties('AWS::ElasticLoadBalancingV2::TargetGroup', { TargetType: 'lambda' });
  });

  it('lets the wake page start only its own wake, and the steps touch only this environment', () => {
    const policies = JSON.stringify(template.findResources('AWS::IAM::Policy'));
    expect(policies).toContain('states:StartExecution');
    expect(policies).toContain('rds:StopDBInstance');
    expect(policies).toContain('elasticloadbalancing:ModifyRule');
    expect(policies).not.toMatch(/"rds:StopDBInstance"[^\]]*"Resource":"\*"/);
  });

  it('has no pause in production', () => {
    const prod = platformStack({ ...ENVIRONMENTS.prod, service: devConfig.service }, { imageTag: 'abc1234' }).template;
    prod.resourceCountIs('AWS::StepFunctions::StateMachine', 0);
    expect(idleAlarms(prod)).toHaveLength(0);
  });
});

/** A fake of the AWS calls, recording what each step did. */
function fakeAws(state: { power: string; db: string; healthy?: number; changedAt?: number; requests?: number }) {
  const calls: string[] = [];
  return {
    calls,
    state,
    aws: {
      getPower: async () => state.power,
      putPower: async (_name: string, value: string) => {
        calls.push(`power=${value}`);
        state.power = value;
      },
      setRulePath: async (_rule: string, path: string) => void calls.push(`route ${path}`),
      setDesiredCount: async (_cluster: string, service: string, count: number) => void calls.push(`${service}=${count}`),
      stopDatabase: async () => {
        calls.push('db stop');
        if (state.db !== 'available') throw Object.assign(new Error('not available'), { name: 'InvalidDBInstanceStateFault' });
        state.db = 'stopping';
      },
      startDatabase: async () => {
        calls.push('db start');
        state.db = 'starting';
      },
      databaseStatus: async () => state.db,
      healthyTargets: async () => state.healthy ?? 0,
      getPowerState: async () => ({ value: state.power, changedAt: state.changedAt ?? 0 }),
      apiRequests: async () => state.requests ?? 0,
    },
  };
}
const ENV = { IDLE_MINUTES: '60', SERVICES: JSON.stringify([{ name: 'web', desiredCount: 1 }, { name: 'api', desiredCount: 1 }, { name: 'worker', desiredCount: 1 }]), TARGET_GROUPS: JSON.stringify(['tg-web', 'tg-api']), RULE_ARN: 'rule', POWER_PARAMETER: 'p', DB_INSTANCE: 'db', CLUSTER: 'c', ALARM_NAME: 'a' };

describe('pause and wake steps', () => {
  it('pauses an awake environment: wake page first, services to zero, database stopped', async () => {
    const fake = fakeAws({ power: 'awake', db: 'available' });
    expect(await makeSteps(fake.aws, ENV)['pause']?.()).toEqual({ paused: true });
    expect(fake.calls).toEqual([`route ${EVERYTHING}`, 'web=0', 'api=0', 'worker=0', 'db stop', 'power=paused']);
  });

  it('pauses only after a full idle window: never right after a wake, never while in use', async () => {
    const hour = 60 * 60_000;
    const justWoke = fakeAws({ power: 'awake', db: 'available', changedAt: Date.now() - 2 * 60_000, requests: 0 });
    expect(await makeSteps(justWoke.aws, ENV)['checkIdle']?.()).toEqual({ paused: false, reason: 'recently awake' });
    expect(justWoke.calls).toEqual([]);
    const inUse = fakeAws({ power: 'awake', db: 'available', changedAt: Date.now() - 2 * hour, requests: 3 });
    expect(await makeSteps(inUse.aws, ENV)['checkIdle']?.()).toEqual({ paused: false, reason: 'in use' });
    const idle = fakeAws({ power: 'awake', db: 'available', changedAt: Date.now() - 2 * hour, requests: 0 });
    expect(await makeSteps(idle.aws, ENV)['checkIdle']?.()).toEqual({ paused: true });
    // As the Lambda handler calls it: the step on its own, not as a method (this crashed in dev, 2026-11-04).
    const detached = fakeAws({ power: 'awake', db: 'available', changedAt: Date.now() - 2 * hour, requests: 0 });
    const checkIdle = makeSteps(detached.aws, ENV)['checkIdle'];
    expect(await checkIdle?.call(undefined)).toEqual({ paused: true });
    expect(detached.calls).toContain('power=paused');
    const paused = fakeAws({ power: 'paused', db: 'stopped', changedAt: 0 });
    expect(await makeSteps(paused.aws, ENV)['checkIdle']?.()).toEqual({ paused: false, reason: 'paused' });
  });

  it('restarts a database that was still stopping when the wake began', async () => {
    const fake = fakeAws({ power: 'paused', db: 'stopping' });
    const steps = makeSteps(fake.aws, ENV);
    await steps['startWake']?.();
    fake.state.db = 'stopped';
    expect(await steps['databaseReady']?.()).toEqual({ ready: false });
    expect(fake.calls.filter((call) => call === 'db start')).toHaveLength(2);
  });

  it('never pauses twice, nor mid-wake', async () => {
    for (const power of ['paused', 'waking']) {
      const fake = fakeAws({ power, db: 'available' });
      expect(await makeSteps(fake.aws, ENV)['pause']?.()).toEqual({ paused: false });
      expect(fake.calls).toEqual([]);
    }
  });

  it('wakes in order and routes back to the app last, re-arming the idle alarm', async () => {
    const fake = fakeAws({ power: 'paused', db: 'stopped' });
    const steps = makeSteps(fake.aws, ENV);
    await steps['startWake']?.();
    expect(await steps['databaseReady']?.()).toEqual({ ready: false });
    fake.state.db = 'available';
    expect(await steps['databaseReady']?.()).toEqual({ ready: true });
    await steps['startServices']?.();
    expect(await steps['targetsHealthy']?.()).toEqual({ healthy: false });
    fake.state.healthy = 1;
    expect(await steps['targetsHealthy']?.()).toEqual({ healthy: true });
    await steps['finishWake']?.();
    expect(fake.calls).toEqual(['power=waking', 'db start', 'web=1', 'api=1', 'worker=1', `route ${NEVER}`, 'power=awake']);
  });

  it('a failed wake goes back to paused: wake page, services to zero, database stopped', async () => {
    const fake = fakeAws({ power: 'waking', db: 'available' });
    expect(await makeSteps(fake.aws, ENV)['abortWake']?.()).toEqual({ paused: true });
    expect(fake.calls).toEqual([`route ${EVERYTHING}`, 'web=0', 'api=0', 'worker=0', 'db stop', 'power=paused']);
    // The database never started (no capacity): stopping it is refused, and that's fine.
    const neverStarted = fakeAws({ power: 'waking', db: 'stopped' });
    expect(await makeSteps(neverStarted.aws, ENV)['abortWake']?.()).toEqual({ paused: true });
    expect(neverStarted.state.power).toBe('paused');
  });

  it('recovers an environment stuck waking past the wake machine’s timeout, never one mid-wake', async () => {
    const midWake = fakeAws({ power: 'waking', db: 'starting', changedAt: Date.now() - 5 * 60_000 });
    expect(await makeSteps(midWake.aws, ENV)['checkIdle']?.()).toEqual({ paused: false, reason: 'waking' });
    expect(midWake.calls).toEqual([]);
    const stuck = fakeAws({ power: 'waking', db: 'available', changedAt: Date.now() - 11 * 24 * 60 * 60_000 });
    expect(await makeSteps(stuck.aws, ENV)['checkIdle']?.()).toEqual({ paused: true, reason: 'stuck waking' });
    expect(stuck.calls).toContain('db stop');
    expect(stuck.state.power).toBe('paused');
  });

  it('stops a paused database that AWS restarted, and leaves an awake one alone', async () => {
    const restarted = fakeAws({ power: 'paused', db: 'available' });
    expect(await makeSteps(restarted.aws, ENV)['keepStopped']?.()).toEqual({ stopped: true });
    const awake = fakeAws({ power: 'awake', db: 'available' });
    expect(await makeSteps(awake.aws, ENV)['keepStopped']?.()).toEqual({ stopped: false });
    expect(awake.calls).toEqual([]);
  });
});

describe('the wake page', () => {
  const page = (power: { value: string; version: number }) => {
    const started: string[] = [];
    return { started, handler: makeHandler({ envName: 'dev', readPower: async () => power, startWake: async (name: string) => void started.push(name) }) };
  };

  it('shows the paused page to a GET and never wakes from it (crawlers only GET)', async () => {
    const { started, handler } = page({ value: 'paused', version: 7 });
    const response = await handler({ httpMethod: 'GET' });
    expect(response.statusCode).toBe(503);
    expect(response.body).toContain('Wake it up');
    expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(started).toEqual([]);
  });

  it('starts one wake per pause from the button, and only shows progress while waking', async () => {
    const paused = page({ value: 'paused', version: 7 });
    expect((await paused.handler({ httpMethod: 'POST' })).statusCode).toBe(303);
    expect(paused.started).toEqual(['wake-7']);
    const waking = page({ value: 'waking', version: 8 });
    const response = await waking.handler({ httpMethod: 'POST' });
    expect(waking.started).toEqual([]);
    expect(response.body).toContain('Waking up');
    expect(response.body).not.toContain('<form');
  });

  it('shows the step, elapsed time and minutes left while waking', async () => {
    const start = Date.UTC(2026, 10, 1, 12, 0, 0);
    const handler = makeHandler({
      envName: 'dev',
      readPower: async () => ({ value: 'waking', version: 9 }),
      startWake: async () => undefined,
      readProgress: async () => ({ startedAt: start, state: 'WaitForDatabase', pastSeconds: [400, 420, 440] }),
      now: () => start + 150_000,
    });
    const response = await handler({ httpMethod: 'GET' });
    expect(response.body).toContain('About <strong>5 minutes</strong> left');
    expect(response.body).toContain('estimate from the last 3 wakes');
    expect(response.body).toContain('● 1 of 3: Starting the database');
    expect(response.body).toContain('2:30');
    expect(response.headers['retry-after']).toBe('15');
  });

  it('still shows the page when progress cannot be read', async () => {
    const handler = makeHandler({
      envName: 'dev',
      readPower: async () => ({ value: 'waking', version: 9 }),
      startWake: async () => undefined,
      readProgress: async () => {
        throw new Error('throttled');
      },
    });
    expect((await handler({ httpMethod: 'GET' })).body).toContain('Waking up');
  });
});

describe('the wake estimate', () => {
  const start = 0;
  it('uses the median of recent wakes, then a typical 7 minutes, never promising zero', () => {
    expect(estimate({ startedAt: start, state: 'StepStartServices', pastSeconds: [300, 900, 360] }, 60_000)).toMatchObject({ phase: 1, leftMinutes: 5, basis: 'the last 3 wakes' });
    expect(estimate({ startedAt: start, state: 'StepStartWake', pastSeconds: [] }, 60_000)).toMatchObject({ phase: 0, leftMinutes: 6, basis: 'a typical wake' });
    expect(estimate({ startedAt: start, state: 'StepTargetsHealthy', pastSeconds: [300] }, 600_000)).toMatchObject({ phase: 2, leftMinutes: 1 });
    expect(estimate(null, 0)).toBeNull();
  });
});
