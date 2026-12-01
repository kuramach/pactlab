# ADR 0079: Hot deploys: open tabs keep working, one-command rollback, automatic rollback on errors, graceful drains (T-205)

**Status:** accepted (Kumar, 2026-11-30: *"a hot deploy, and if something is wrong, roll it back without any downtime"*; *"Yes for the free ones now."*). Amends ADR 0019 (deploys) and corrects the spec's §15 description of blue/green: Pactlab runs ECS rolling deployments, not CodeDeploy.

## Context
- **Already hot:** rolling deploys (`minHealthyPercent: 100`, `maxHealthyPercent: 200`), ALB health checks, sessions in cookies, the ECS circuit breaker, expand-only migrations.
- **Missing:** a tab opened before a deploy loses its JavaScript chunks and Server Actions; rollback meant redeploying an old commit (a rebuild); a release that passes health checks but errors stays up; the API drained for 15 seconds, so an upload or a long AI answer in flight could be cut.

## Decision
1. **Version skew.**
   - **Deployment id:** Next.js 16's `deploymentId` (read from the bundled docs: it adds `?dpl=` to assets and `x-deployment-id` to navigations, and a mismatch makes a navigation a full page load). It is the commit the web image was built from, written by the deploy to `apps/web/.deployment-id` before the build (`next.config.ts` reads it; `NEXT_DEPLOYMENT_ID` also works). Not the release tag: the web image is reused unchanged across releases that do not touch it, and a stable id avoids needless reloads.
   - **Previous releases' page files: carried in the image.** The bake pushes the web as `<tag>-build`; `scripts/carry-web-static.sh` pulls the image the web runs now, and builds `<tag>` from `<tag>-build` with the previous three releases' `/_next/static` files layered in. The new build's own files always win (with a deployment id, Next's build id is constant, so a few file names repeat). Each image lists the files it brought in `apps/web/.next/static-releases/` (outside `/_next`, never served); the next build keeps the newest three lists of the image before it. Chosen over S3 behind a distribution because the app has no distribution (the ALB serves it), and S3 would add a bucket, an API route and a proxy fallback: the image carry adds one script and one workflow step, and nothing runs at request time. The intermediate `-build` tags expire after a day (ECR lifecycle).
   - **Stale Server Actions:** Next throws `UnrecognizedActionError` (`unstable_isUnrecognizedActionError`). The app's error boundary and the banner show "Pactlab was updated: refresh" instead of the error page; no bug is filed.
   - **The banner:** every three minutes, while the tab is visible, the app reads `/health` (the API's cached release, already public and cheap) and, when the release differs from the one the page loaded on, shows "A new version of Pactlab is ready. Refresh". It never reloads by itself.
2. **One-command rollback, no rebuild.**
   - **Release history:** after its smoke test and bake, every deploy records the commit, tag and the four image tags (web, api, worker, tools) newest first in the SSM parameter `/pactlab/<env>/releases` (eight kept), written by the workflow (`scripts/record-release.sh`, `infra/cdk/bin/releases.ts`), not by CloudFormation.
   - **`rollback.yml`:** `workflow_dispatch` (environment; optional release tag or commit, default the previous successful release; dry run). Same GitHub Environment and approval as a deploy, same concurrency group, the same CDK context (a test keeps the two Names steps identical). It checks the images are still in ECR, then `cdk deploy` with the target's image tags: the same rolling update, no build. A release rolled back from is marked and never the next default target. Infrastructure is the dispatched commit's (main): only images change.
   - **Contract migrations refuse it.** A contract migration's folder ends in `__contract` (a double underscore: `20261219000200_contract_scrub` is an expand migration about contracts). Any added between the target's commit and the running one refuses the rollback with the folders named. None exist today.
   - **`scripts/rollback.sh <env> [tag] [--dry-run]`** dispatches it and prints the run link.
3. **Automatic rollback on errors.**
   - **Alarms per web and API target group** (`infra/cdk/config/deploy-safety.ts`, reasons there): target 5xx rate over 2% in 2 of 3 one-minute periods; p95 target response time over 3 s (web) or 5 s (API) in 2 of 3. Both read 0 below 10 requests a minute, so a quiet night never rolls a release back on one unlucky request.
   - **ECS deployment alarms** (`enableDeploymentAlarms`, `ROLLBACK_ON_ALARM`, aws-cdk-lib 2.272.0) on the web and API services; the circuit breaker stays for tasks that never get healthy. The worker serves no traffic and has none.
   - **The workflows wait through the bake** (`scripts/deploy-watch.sh wait`) until both services' rollouts are COMPLETED, and on failure say plainly "Rolled back: alarm …" with ECS's own reason.
4. **Graceful drains.**
   - **Careful rollout (stage, live):** web and API target groups drain for 60 s (`CAREFUL_DRAIN_SECONDS`) and the containers' `stopTimeout` is 60 s; the worker's is 120 s (Fargate's maximum). dev and qa stay fast (5 s).
   - **API on SIGTERM:** Nest's shutdown hooks close Fastify, which answers new requests 503 while closing and lets those in flight finish. Node closes only the connections idle at that moment, so a kept-alive connection would hold the close open for Fastify's 72-second keep-alive; while closing, every response now says `Connection: close` (`closeConnectionsWhenDraining`), so the task exits as soon as its last request is answered. There are no long-lived streams (no SSE or WebSocket in the API or web today), so there is no reconnect event to send.
   - **Worker on SIGTERM:** `worker.close()` waits for the current job; a job cut short by SIGKILL is re-queued by BullMQ as stalled, and jobs are replay-safe.
   - **Uploads:** one request with no resumable path, so a cut-off upload is tried once more automatically with a clear message; a retry of a file that did arrive comes back as a duplicate.

## Consequences
- **Deploy role:** new permissions (release history, `cloudwatch:DescribeAlarms`, pulling the previous web image). Kumar runs `scripts/deploy-access.sh live` (and per environment) before the first deploy with this change.
- **Known limits:**
  - A page with a background refresh (`Pending`) at the moment of a deploy reloads on its next refresh, because Next hard-navigates on a deployment mismatch. Rare, and only on those pages.
  - After a rollback, a tab opened on the newer release hard-navigates on its next click; its newer chunks are not in the older image.
  - A deploy meant to fix a release that is already erroring may itself see the alarm firing: roll back instead (runbook).
  - ECS's bake period for rolling deployments is ECS's own; the workflow waits for it, whatever its length.
- **Not now (Kumar, 2026-11-30):** a second task per service across two zones, about $35 a month on live, until paying customers (`tasks/ready/T-198.md` §D).
- **The browser journey (T-205b):** `apps/e2e/specs/version-skew.spec.ts` builds a copy of the web twice (deployment ids A and B, B carrying A's page files) and serves them in turn on one port: a page from A whose files are fetched after the switch still starts, a navigation is a full page load of B, a Server Action from A says "Pactlab was updated" with Refresh, and a new release on `/health` shows the banner without reloading. The lower-level proofs stay (web unit and render tests, the carry script against a fake Docker, CDK and workflow tests).
- **Rollback of this change:** remove the alarms (`enableDeploymentAlarms`) and the drain config, and the new workflow steps; the release history parameter can stay.
