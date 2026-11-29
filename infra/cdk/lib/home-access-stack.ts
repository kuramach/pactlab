import { CfnOutput, Duration, RemovalPolicy, Stack, Tags, type StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';

/** The environments the home box runs (T-190). Live is never one of them. */
export const HOME_ENVIRONMENTS = ['dev', 'qa', 'stage'] as const;
export type HomeEnvironment = (typeof HOME_ENVIRONMENTS)[number];

export interface PactlabHomeAccessStackProps extends StackProps {
  /** The SES domain identity the home environments send as (the stage account's own, verified there). */
  readonly emailIdentityDomain: string;
}

/**
 * The thin AWS layer the home environments still call (T-190, docs/runbooks/home-server.md): Bedrock,
 * SES and S3, in the **stage account**, where Bedrock is verified working. Per home environment: a
 * documents bucket and its KMS key, and an IAM user allowed only that bucket and key, Claude on
 * Bedrock and sending as the stage identity. Nothing else: no IAM, no other bucket, no other account.
 *
 * The users' access keys are created by Kumar with the CLI (`aws iam create-access-key`) and written
 * straight into the box's secrets file, never into a template, an output or the repository. Deployed once
 * by Kumar with the stage profile; never by an agent or CI:
 *   cdk deploy PactlabHomeAccess -c pactlab:home:account=<stage account id> --profile pactlab-stage
 */
export class PactlabHomeAccessStack extends Stack {
  readonly users: Record<HomeEnvironment, iam.User>;

  constructor(scope: Construct, id: string, props: PactlabHomeAccessStackProps) {
    const { emailIdentityDomain, ...stackProps } = props;
    super(scope, id, stackProps);
    Tags.of(this).add('pactlab:component', 'home-access');

    const users = {} as Record<HomeEnvironment, iam.User>;
    for (const name of HOME_ENVIRONMENTS) {
      const key = new kms.Key(this, `${name}DocumentsKey`, {
        alias: `alias/pactlab-home-${name}-documents`,
        description: `Pactlab home ${name}: documents`,
        enableKeyRotation: true,
        removalPolicy: RemovalPolicy.RETAIN,
      });
      const bucket = new s3.Bucket(this, `${name}Documents`, {
        encryption: s3.BucketEncryption.KMS,
        encryptionKey: key,
        bucketKeyEnabled: true,
        blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
        enforceSSL: true,
        versioned: true,
        lifecycleRules: [{ noncurrentVersionExpiration: Duration.days(30) }],
        removalPolicy: RemovalPolicy.RETAIN,
      });
      const user = new iam.User(this, `${name}User`, { userName: `pactlab-home-${name}` });
      const policy = new iam.Policy(this, `${name}Policy`, {
        statements: [
          new iam.PolicyStatement({ sid: 'Documents', actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject'], resources: [bucket.arnForObjects('*')] }),
          new iam.PolicyStatement({ sid: 'DocumentsList', actions: ['s3:ListBucket'], resources: [bucket.bucketArn] }),
          new iam.PolicyStatement({ sid: 'DocumentsKey', actions: ['kms:Encrypt', 'kms:Decrypt', 'kms:GenerateDataKey'], resources: [key.keyArn] }),
          // Claude only: the US inference profiles in this account, and the foundation models they route to.
          new iam.PolicyStatement({
            sid: 'Bedrock',
            actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream', 'bedrock:Converse', 'bedrock:ConverseStream'],
            resources: [
              `arn:${this.partition}:bedrock:*::foundation-model/anthropic.claude-*`,
              `arn:${this.partition}:bedrock:${this.region}:${this.account}:inference-profile/us.anthropic.claude-*`,
            ],
          }),
          new iam.PolicyStatement({
            sid: 'Email',
            actions: ['ses:SendEmail', 'ses:SendRawEmail'],
            resources: [`arn:${this.partition}:ses:${this.region}:${this.account}:identity/${emailIdentityDomain}`],
          }),
        ],
      });
      user.attachInlinePolicy(policy);
      users[name] = user;
      new CfnOutput(this, `${name}Bucket`, { value: bucket.bucketName, description: `DOCUMENT_BUCKET for home ${name}` });
      new CfnOutput(this, `${name}Key`, { value: key.keyArn, description: `DOCUMENT_KMS_KEY_ID for home ${name}` });
      new CfnOutput(this, `${name}UserName`, { value: user.userName, description: `aws iam create-access-key --user-name … for home ${name}` });
    }
    this.users = users;
  }
}
