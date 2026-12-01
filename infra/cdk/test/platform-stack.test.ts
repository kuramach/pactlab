import { App, Aspects, RemovalPolicy, Stack } from 'aws-cdk-lib';
import type { Template } from 'aws-cdk-lib/assertions';
import { Annotations, Match } from 'aws-cdk-lib/assertions';
import type * as rds from 'aws-cdk-lib/aws-rds';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { describe, expect, it } from 'vitest';
import { ENVIRONMENT_NAMES, ENVIRONMENTS, prodConfig, stageConfig } from '../config';
import { PactlabPlatformStack } from '../lib/platform-stack';
import { platformStack } from './helpers';
import {
  assertTargetAccount,
  STATEFUL_RESOURCE_TYPES,
  StatefulProtectionAspect,
} from '../lib/protection';

function synth(name: (typeof ENVIRONMENT_NAMES)[number]) {
  const { stack, template } = platformStack(ENVIRONMENTS[name]);
  return { stack, template };
}

function statefulResources(template: Template) {
  return STATEFUL_RESOURCE_TYPES.flatMap((type) => Object.values(template.findResources(type)));
}

describe('environment configs', () => {
  it('declares one named profile per environment and protects only stage and prod', () => {
    for (const name of ENVIRONMENT_NAMES) {
      expect(ENVIRONMENTS[name].profile).toBe(`pactlab-${name}`);
      expect(ENVIRONMENTS[name].protectedState).toBe(name === 'stage' || name === 'prod');
    }
  });

  it('keeps production on long backups and compliance-mode audit retention (Multi-AZ returns with the scaled profile)', () => {
    // Skinny interim profile (T-102): single-AZ until the flip back to the scaled target.
    expect(prodConfig.database.multiAz).toBe(false);
    expect(prodConfig.database.backupRetentionDays).toBeGreaterThanOrEqual(35);
    expect(prodConfig.auditArchive.mode).toBe('COMPLIANCE');
    // Stage matches live's skinny size (ADR 0063): single-AZ t4g.medium, 3 days of backups, one Redis node.
    expect(stageConfig.database).toMatchObject({ instanceClass: 't4g', instanceSize: 'medium', multiAz: false, allocatedStorageGiB: 50, backupRetentionDays: 3 });
    expect(stageConfig.redis.numCacheClusters).toBe(1);
  });

  it('keeps pilot guardrails on and LIVE connectors off in production', () => {
    expect(prodConfig.featureFlags).toEqual({ pilotMode: true, liveConnectors: false });
  });

  it('switches live Buildium on in live only (T-201b)', () => {
    for (const name of ENVIRONMENT_NAMES) expect(ENVIRONMENTS[name].service?.buildiumLive === true).toBe(name === 'prod');
  });
});

describe.each(['stage', 'prod'] as const)('%s stack', (name) => {
  const { stack, template } = synth(name);

  it('enables termination protection and passes the protection policy check', () => {
    expect(stack.terminationProtection).toBe(true);
    Annotations.fromStack(stack).hasNoError('*', Match.anyValue());
  });

  it('retains every stateful resource on deletion and replacement', () => {
    const resources = statefulResources(template);
    expect(resources.length).toBeGreaterThanOrEqual(5);
    for (const resource of resources) {
      expect(resource).toMatchObject({ DeletionPolicy: 'Retain', UpdateReplacePolicy: 'Retain' });
    }
  });

  it('protects the database from deletion and runs it with the configured AZ redundancy', () => {
    template.hasResourceProperties('AWS::RDS::DBInstance', {
      DeletionProtection: true,
      // Stage is Multi-AZ today; prod is single-AZ on the skinny interim profile (T-102).
      MultiAZ: ENVIRONMENTS[name].database.multiAz,
      StorageEncrypted: true,
      KmsKeyId: Match.anyValue(),
    });
  });

  it('versions the evidence bucket and blocks public access', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      VersioningConfiguration: { Status: 'Enabled' },
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  it('locks the audit archive with the configured retention', () => {
    const { mode, days } = ENVIRONMENTS[name].auditArchive;
    template.hasResourceProperties('AWS::S3::Bucket', {
      ObjectLockEnabled: true,
      ObjectLockConfiguration: {
        ObjectLockEnabled: 'Enabled',
        Rule: { DefaultRetention: { Mode: mode, Days: days } },
      },
    });
  });

  it('rotates the data key', () => {
    template.hasResourceProperties('AWS::KMS::Key', { EnableKeyRotation: true });
  });

  it('publishes approved feature flags', () => {
    template.hasResourceProperties('AWS::SSM::Parameter', {
      Name: `/pactlab/${name}/feature-flags`,
      Value: JSON.stringify(ENVIRONMENTS[name].featureFlags),
    });
  });
});

describe.each(['dev', 'qa'] as const)('%s stack', (name) => {
  it('is not termination-protected and can be torn down', () => {
    const { stack, template } = synth(name);
    expect(stack.terminationProtection).toBe(false);
    template.hasResourceProperties('AWS::RDS::DBInstance', { DeletionProtection: false });
  });
});

describe('StatefulProtectionAspect', () => {
  it('rejects a stack without termination protection or retained state', () => {
    const stack = new Stack(new App(), 'Unprotected');
    new s3.Bucket(stack, 'Bucket', { removalPolicy: RemovalPolicy.DESTROY });
    Aspects.of(stack).add(new StatefulProtectionAspect());
    const annotations = Annotations.fromStack(stack);
    annotations.hasError('/Unprotected', Match.stringLikeRegexp('termination protection'));
    annotations.hasError('/Unprotected/Bucket/Resource', Match.stringLikeRegexp('must RETAIN'));
  });

  it('rejects a protected stack whose database lost deletion protection', () => {
    const stack = new PactlabPlatformStack(new App(), 'Weakened', { config: prodConfig });
    (stack.database!.node.defaultChild as rds.CfnDBInstance).deletionProtection = false;
    Annotations.fromStack(stack).hasError(
      '/Weakened/Postgres/Resource',
      Match.stringLikeRegexp('deletion protection'),
    );
  });
});

describe('assertTargetAccount', () => {
  it('fails closed when credentials resolve to another account', () => {
    expect(() => assertTargetAccount('prod', '111111111111', '222222222222')).toThrow(
      /different account/,
    );
  });

  it('accepts a matching account and environment-agnostic synthesis', () => {
    expect(() => assertTargetAccount('prod', '111111111111', '111111111111')).not.toThrow();
    expect(() => assertTargetAccount('prod', undefined, '222222222222')).not.toThrow();
  });

  it('rejects malformed account ids', () => {
    expect(() => assertTargetAccount('stage', 'prod-account', undefined)).toThrow(/12-digit/);
  });
});
