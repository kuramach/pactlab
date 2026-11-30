# Rollback

Pick the narrowest rollback that removes the fault. Never roll back by
deleting or replacing stateful resources.

Pactlab deploys are **rolling** (ADR 0019, ADR 0079): new tasks start beside the
old ones, take traffic once healthy, and the old ones drain. There is no
blue/green task set. Two things roll a release back by themselves; one
command does the rest.

| Change type                   | Rollback                                                                                                                                                                                                      | Owner                       | Data impact   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ------------- |
| Application release           | Automatic while it deploys (circuit breaker, deployment alarms). Afterwards: `scripts/rollback.sh <env>` re-applies the previous release's already-built images, no build.                                   | Release owner               | None          |
| Feature flag                  | Revert the config commit in `infra/cdk/config/<env>.ts`; release normally.                                                                                                                                     | Release owner               | None          |
| Expand migration              | Leave it in place: expand steps are backward-compatible by rule. Roll back the application only.                                                                                                              | Release owner + DB owner    | None          |
| Contract migration            | Not reversible by rollback; `rollback.yml` refuses to go back past one. Must ship with a written compensating procedure reviewed before release; follow that procedure, or fix forward.                      | DB owner                    | Per procedure |
| Infrastructure (non-stateful) | Revert the CDK commit in a PR; deploy normally. (`rollback.yml` changes images only, with main's infrastructure.)                                                                                              | Infra owner                 | None          |
| Infrastructure (stateful)     | Not via rollback. Termination protection, `Retain` and deletion protection keep the resource; restore from backup per [recovery-drill.md](recovery-drill.md) if data was harmed.                              | Infra owner + incident lead | Restore       |
| Connector misbehaviour        | Switch the deal connection back to `FIXTURE` (audited) or stop syncs; findings already accepted keep their lineage.                                                                                           | Deal lead                   | None          |

## What rolls back by itself

- **The circuit breaker:** a new task that never passes its health checks. ECS
  stops it and keeps the old tasks serving.
- **Deployment alarms** (T-205): while a release rolls out, and for ECS's bake
  period after, ECS watches four alarms per environment and rolls back on any:

  | Alarm | Fires when |
  | --- | --- |
  | `pactlab-<env>-web-5xx-rate`, `pactlab-<env>-api-5xx-rate` | over 2% of requests answer 5xx in 2 of 3 minutes |
  | `pactlab-<env>-web-p95-latency` | p95 response time over 3 s in 2 of 3 minutes |
  | `pactlab-<env>-api-p95-latency` | p95 response time over 5 s in 2 of 3 minutes |

  All read 0 below 10 requests a minute, so a quiet night never rolls back on
  one request. Thresholds and their reasons: `infra/cdk/config/deploy-safety.ts`.
- **What you see:** the deploy run fails, and its summary says
  **"Rolled back: alarm pactlab-prod-api-5xx-rate"** (or ECS's own reason).
  Traffic is on the previous release; nothing else to do in the moment. Find
  the cause before deploying again.

## One-command rollback

```bash
scripts/rollback.sh live                 # to the previous successful release
scripts/rollback.sh live v2026.11.4      # to a named release (or a commit)
scripts/rollback.sh live --dry-run       # the plan and the change set; changes nothing
```

It dispatches `.github/workflows/rollback.yml` and prints the run's link. The
run waits for the same GitHub Environment approval as a deploy: approve it in
the GitHub app. Then, with no build:

1. It reads `/pactlab/<env>/releases` (every deploy records its commit, tag and
   image tags there) and picks the target: the named release, else the newest
   earlier one that was not itself rolled back.
2. It refuses, with the reason in the run, when no earlier release is recorded,
   when an image is gone from ECR (20 are kept), or when a **contract
   migration** (a folder ending `__contract`) ran since the target. There are
   none today.
3. It re-applies the stack with the target's images: the same rolling update as
   a deploy. Traffic is on the old version when the new tasks pass their health
   checks; expect about 4–5 minutes from approval. (Measure it on the first
   drill and write the figure here.)
4. It smoke-tests, waits through the bake, and records the rollback, marking the
   release it left so the next default rollback skips it.

**A release that is already erroring:** roll back rather than deploying a fix
on top: the deployment alarms are firing, so ECS may roll the fix back too.

## Procedure

1. Declare the incident; name the incident lead.
2. If the deploy rolled itself back, read its summary for the alarm and stop
   here unless the old release is also unhealthy.
3. Otherwise run `scripts/rollback.sh <env> --dry-run`, read the plan, then
   `scripts/rollback.sh <env>` and approve it.
4. Verify health checks, error rate, queue depth and a fixture smoke on the
   affected environment (QA/stage) or a read-only probe (production).
5. Record the rollback in the incident ticket (the release history records it
   in AWS).

## Triggers

Roll back without waiting for root cause when: health checks fail after
bake; error rate or p95 latency breaches its alarm; any authorization,
tenancy or citation-enforcement test fails in post-deploy smoke; or audit
event writes fail.

## Before the first deploy with T-205

The deploy role needs new permissions (release history, reading alarms, pulling
the previous web image). Kumar runs `scripts/deploy-access.sh live` (and per
environment that deploys) once. Until the first deploy records a release,
`rollback.yml` has nothing to go back to and says so.
