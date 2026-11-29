# ADR 0074: A home box for CI and dev/qa/stage; live stays on AWS (T-190)

**Status:** accepted (Kumar's decisions, 2026-11-27). Amends ADR 0019 (where dev, qa and stage run) and the
spec's §15 statement that AWS runs every environment. Runbook: `docs/runbooks/home-server.md`.

## Context
- The repository goes private. At November's pace (497 ci.yml runs in 8 days, ~21 billable minutes each)
  GitHub-hosted CI on a private repo would cost about $300/month.
- The parked AWS dev, qa and stage environments bill even asleep (ADR 0063), and more awake.
- Kumar buys a GMKtec K8 Plus (8C/16T, 32 GB, 1 TB NVMe, dual 2.5GbE) for the house network.

## Decision
1. **Order is a security rule:** the repo is private before any self-hosted runner is attached.
   `register-runners.sh` asks GitHub and refuses a public repository; jobs reach the box only once the
   repository variable `PACTLAB_CI_RUNNER` is set.
2. **CI:** three runner instances (`pactlab-home`, user `runner`) run `ci.yml`, `e2e-full.yml` and
   `integration-live.yml`. *Deviation from the brief's literal `runs-on: [self-hosted, pactlab-home]`:* the
   label comes from the variable, falling back to `ubuntu-latest`, so CI keeps working before the box
   exists and whenever it is down (delete the variable). Service containers publish on free host ports and
   each instance has its own e2e ports, so jobs never collide. Workflows that touch AWS, or need macOS and
   Windows, stay GitHub-hosted (runbook §3).
3. **Isolation on one box:** two users without sudo, homes 0700, nobody in the `docker` group, each with
   its own rootless Docker. CI cannot read the environments' secrets or reach their daemon.
4. **dev, qa, stage at home:** one compose stack each (user `envs`), the local-dev topology with the
   deployed images built on the box (x86_64). Postgres and Redis local; Caddy for the ALB; no published port.
5. **Thin AWS layer in the stage account** (`PactlabHomeAccess`): per environment a bucket, its key and an
   IAM user allowed only those, Claude on Bedrock and SES as the stage identity. Long-lived keys, by
   Kumar's decision, on the box only; never in the repo, a template or an output, and never for the prod
   account.
6. **Outside access:** a locally-managed Cloudflare Tunnel (outbound only) and Cloudflare Access: qa and
   stage for Kumar and the allowlisted tester, dev for Kumar only. *Deviation:* the home apps take the app
   hosts `app.<env>.pactlab.ai` (OAuth registrations name them), not the site hosts `<env>.pactlab.ai`.
7. **AWS dev, qa and stage** idle-pause (they hibernate themselves); destroying them waits for Kumar's go.
8. **T-157 pre-production log triage is retired** for dev, qa and stage (reason in the runbook); live's
   (T-150) is unchanged.

## Consequences
- CI minutes for the heavy workflows cost nothing; a power or network cut at home stalls CI until the
  variable is cleared.
- The pactlab.ai zone must move to Cloudflare for tunnel hostnames, a change that also hosts live's DNS
  records (all kept DNS-only). It is Kumar's step, with a checklist.
- Stage at home holds real customer documents only once the data disk is encrypted (TPM-bound LUKS).
- Webhooks cannot pass Access at home; email events and provider callbacks are off there.
- Rollback: clear `PACTLAB_CI_RUNNER`; point each `app.<env>` back at its Route 53 zone and wake the AWS
  environment (`scripts/env-wake.sh`).
