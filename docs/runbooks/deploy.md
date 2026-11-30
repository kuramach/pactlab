# Deploy

Stage and production are deployed **only** by GitHub Actions after the GitHub
Environment approval gate. Local `pactlab-stage` / `pactlab-prod` profiles are
read-and-plan only; a laptop cannot and must not deploy them.

## What the CDK app enforces

`infra/cdk` builds one `PactlabPlatformStack` per environment from
`config/{dev,qa,stage,prod}.ts`. For stage and production
(`protectedState: true`) synthesis **fails** unless:

- stack termination protection is on;
- every RDS instance/cluster, S3 bucket, KMS key and Secrets Manager secret has
  `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`;
- RDS deletion protection is on.

Account IDs are never committed. The workflow passes
`-c pactlab:<env>:account=<12-digit id>`; synthesis fails closed if the
active credentials resolve to a different account.

## Release procedure

1. Merge to `main` with green CI (lint, typecheck, unit, fixtures,
   integration, `cdk synth`).
2. Tag the release. Resolve the tag to its commit SHA and image digests.
3. Plan, read-only, with the target profile:

   ```bash
   aws sso login --profile pactlab-prod
   aws sts get-caller-identity --profile pactlab-prod
   pnpm --filter @pactlab/cdk exec cdk diff PactlabProd --profile pactlab-prod \
     -c pactlab:prod:account=<id>
   ```

4. Review the diff: resources added/changed/**replaced**/removed, IAM and
   security changes, stateful-resource risk. Any deletion, replacement or
   weakened protection of a stateful production resource stops the release —
   it is not approved through the ordinary workflow.
5. Store the full diff with the release record.
6. Dispatch the release workflow for the tag; an authorized reviewer approves
   the GitHub Environment gate.
7. The workflow runs the one-off migration task first; non-zero exit stops the
   release. Then the rolling update, with health checks and deployment alarms;
   the workflow waits through the bake and says which alarm rolled it back, if
   one did ([rollback.md](rollback.md)).
8. Record environment, tag, SHA, digests, diff, run URL, operator, approver,
   timestamps, migration result and outcome in the deployment log.

If the code, config, context, digest or target account changes after the
diff was reviewed, rerun and re-review the diff.

## Application environments (ADR 0019)

The running application (web, api and worker on Fargate behind one HTTPS host)
is deployed by `.github/workflows/deploy.yml`, dispatched per environment
behind its GitHub Environment gate. The order is: images, then the release on
the one-off tasks only, then migrations, then the services. Dev is wired today;
the operator steps are in `docs/runbooks/environments.md`.

Live scans uploads with GuardDuty Malware Protection for S3 (T-103) and refuses
to start without it; the deploy that brings it is described in
`docs/runbooks/malware-scanning.md`.

## What users see during a deploy (T-205, ADR 0079)

A deploy is a rolling update: new tasks start beside the old ones and take
traffic once they pass their health checks; the old ones then drain for 60
seconds (stage and live) before they stop. Nobody is signed out (sessions are
cookies) and nothing is down.

- **Working in an open tab:** pages keep working. The web image carries the
  previous three releases' page files, so a tab loaded before the deploy still
  loads its chunks. Its next click to another page is a full page load of the
  new release (Next.js's deployment id).
- **The banner:** within a few minutes, a small notice says "A new version of
  Pactlab is ready. Refresh". It never reloads by itself, so a half-filled form
  is never lost; the person refreshes when ready.
- **A button pressed on an old page** (a Server Action the new release no longer
  has): "Pactlab was updated: refresh", with nothing saved, instead of an error.
- **An upload or a long answer in flight** finishes: the old task keeps serving
  it while it drains. An upload cut off anyway is tried once more, with a note
  saying so.
- **Background jobs:** the old worker finishes its current job (up to two
  minutes); a job cut short is picked up again by the new worker.
- **If the release misbehaves:** ECS rolls it back by itself within minutes
  (deployment alarms); users see at most a few errors before the old release is
  serving again.
