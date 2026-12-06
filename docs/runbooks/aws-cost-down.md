# AWS cost-down (T-216)

Kumar, 2026-12-03: November hosting was too high; run only live on AWS. November 2026 statement (management account, consolidated): **$336.80** ($332.19 AWS + $4.61 Marketplace). Live by design is about $150–180 a month (`infra/cdk/config/prod.ts`).

## Why env-power-idle failed (found, fix needs Kumar)

Every scheduled run since at least 2026-12-04 failed at `aws-actions/configure-aws-credentials` with "Could not load credentials". The cause: the GitHub Environments `dev-power`, `qa-power` and `stage-power` exist but have **no variables**, so `AWS_POWER_ROLE_ARN` is empty (`gh variable list --env dev-power` is empty). Hibernate step 4 and step 5 in [hibernate.md](hibernate.md) were never finished, so `env-power.yml` (hibernate and wake) cannot work either.

Code change in this task: the workflow now fails at a "Require the power role" step that names the missing variable, and writes a per-environment power-state table to the run summary.

**To finish (needs AWS credentials, so not done by an agent):**
1. `scripts/aws.sh login`, then `PACTLAB_LIVE_ACCOUNT=<live account id> scripts/deploy-access.sh dev qa` and `... stage`.
2. Put each `PowerRoleArn` output in that environment's `AWS_POWER_ROLE_ARN` (plus `AWS_ACCOUNT_ID`, `SLEEP_CERTIFICATE_ARN`) per hibernate.md step 4.
3. `gh workflow run env-power-idle.yml`, then `gh run watch`. The run summary lists each environment's power state. Done when all three jobs are green.
4. `scripts/aws.sh status` shows paused or awake per environment. Anything awake with no reason: `scripts/env-hibernate.sh <env>`, and note why it was awake.

## Stage right-sizing

Already at the playbook targets in code (`infra/cdk/config/stage.ts`): `multiAz: false`, `backupRetentionDays: 3` (below the 7 days the task proposed). No change; there is no saving left here. Stage is `t4g.medium`, one Redis node, one NAT instance.

## Cost split (not yet produced)

The November per-account split needs Cost Explorer, which needs a signed-in management session (`scripts/aws.sh login`, then `scripts/aws.sh cost 2026-11-01 2026-12-01`). The session here had expired, so no figures are invented. Paste the output here when run:

| Account | November | Note |
|---|---|---|
| management | | org services, Marketplace $4.61 |
| live | | expected $150–180 |
| dev + qa | | |
| stage | | |

**Always-on remainder per parked env** (idle-pause and hibernate cannot remove these while the stack exists): load balancer, NAT instance, Redis node (unless hibernated), RDS storage and snapshots, Route 53 zone, ACM/WAF if any. Read the per-product split from `scripts/aws.sh cost` by environment tag.

**Steady state target** (after T-190's home envs soak, and Kumar approves destroying the AWS dev/qa stacks): live + Bedrock via stage + SES + S3 + the management account's org services. Destruction stays gated on Kumar's explicit go.
