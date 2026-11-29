# Home server: CI runners and dev/qa/stage at home (live stays on AWS)

T-190, ADR 0074. The box is a GMKtec K8 Plus (Ryzen 7 8845HS, 32 GB, 1 TB NVMe plus a free M.2 slot,
two Intel 2.5GbE ports) on Kumar's network, headless after setup. It runs:

- **CI:** three GitHub Actions runners, `pactlab-home-1..3`, label `pactlab-home`, as the `runner` user.
- **dev, qa and stage:** one container stack each, as the `envs` user, reached through a Cloudflare Tunnel
  behind Cloudflare Access.
- **Never live.** Live stays on AWS, unchanged. The box holds no production credentials and opens no
  inbound port.

Everything an agent could build is in the repo:

| Piece | Where |
|---|---|
| Provisioning | `scripts/home-server/provision.sh` |
| Runner registration | `scripts/home-server/register-runners.sh` |
| Environments (init, edge, deploy, seed, backup, status, timers) | `scripts/home-server/env.sh` |
| Reboot check | `scripts/home-server/box-check.sh` |
| Stacks | `infra/home-server/compose/{env,edge}.yml` |
| Routing | `infra/home-server/caddy/Caddyfile`, `infra/home-server/cloudflared/config.yml` |
| Settings per environment (no secrets) | `infra/home-server/env/<env>.env` |
| Timers | `infra/home-server/systemd/` |
| The thin AWS layer | `infra/cdk/lib/home-access-stack.ts` (`PactlabHomeAccess`, stage account) |
| Checks | `infra/cdk/test/home-server.test.ts` |

Every on-box step below is Kumar's. Status lines marked **Record** are filled in when done.

---

## 0. Order of operations (a security rule)

1. The repository is **private** (section 2).
2. Only then are runners attached (section 4).
3. Only then is `PACTLAB_CI_RUNNER` set (section 4), which is what sends jobs to the box.

`register-runners.sh` refuses while GitHub reports the repository as public. GitHub warns never to run
self-hosted runners on a public repository: anyone can open a pull request and run code on the machine.

## 1. Box rebuild from bare metal

Do this the first time, and any time the box is rebuilt. Nothing on the box is precious except the env
secrets files (section 5) and stage's database (backed up nightly, section 7).

1. **BIOS (one time, on a display):**
   - Wake-on-LAN: on (often "Wake on LAN" or "Power On by PCI-E").
   - Auto Power On / "Restore on AC power loss": **Power On**.
   - Leave Secure Boot on. Note the BIOS version.
2. **Install Ubuntu Server LTS** (24.04 or the current LTS) from USB:
   - Disk: the 1 TB NVMe. If the second M.2 is fitted, see "Encryption" below before you partition.
   - Create Kumar's admin account. Enable OpenSSH. No snaps.
3. **SSH key:** from the Mac, `ssh-copy-id <admin>@<box LAN address>`, then check you can sign in with the
   key. `provision.sh` turns passwords off and refuses to run without a key.
4. **Get the scripts on the box.** The repo is private: on the box, `gh auth login` as Kumar, then
   `gh repo clone kuramach/pactlab ~/pactlab`. (Before the private flip, a plain `git clone` works.)
5. **Provision:** `cd ~/pactlab && sudo scripts/home-server/provision.sh` (add `--cockpit` for the browser
   dashboard, reachable only over the tailnet on port 9090).
6. **Tailscale:** `sudo tailscale up`, approve the box in the Tailscale admin console, disable key expiry
   for it. From now on SSH over the tailnet only: the firewall refuses SSH on the LAN.
7. **Disconnect the display.** The box is headless from here.

### Encryption (decision for Kumar)

Unattended reboot and a full-disk passphrase don't mix: a passphrase prompt stops the box at boot.
Options, in order of preference:

- **TPM-bound LUKS on the data disk** (the second M.2): `systemd-cryptenroll --tpm2-device=auto` and
  `tpm2-device=auto` in `/etc/crypttab`, with both users' homes (and so Docker's data) on it. Unlocks at
  boot without a person; the disk is unreadable if removed.
- No encryption. Acceptable for dev and qa (synthetic data only). **Not** acceptable for stage while
  customers test there with real documents (ADR 0019): page text extracted from their documents lives in
  stage's Postgres. Until the data disk is encrypted, stage at home takes synthetic data only.

**Record:** chosen option, date.

### Verify and record

| Check | How | Record |
|---|---|---|
| Wake-on-LAN | `sudo poweroff`; from another machine on the LAN, send a magic packet to the MAC that `provision.sh` printed (`wakeonlan <mac>`, or the Tailscale/Fing app). The box boots. | date, port used |
| Auto Power On | Pull the power cord for 30 s, plug it back in. The box boots without a button press. | date |
| Unattended return | After either test, `sudo scripts/home-server/box-check.sh` prints only `ok` lines. | date, time to all-ok |

## 2. Private-flip checklist

Kumar's settings click; the checklist around it:

1. **Before:**
   - Confirm nothing public depends on the repo being public: the demo data lives in the separate public
     `kuramach/pactlab-demo-data` repository (not this one), and the site is built here and published to S3.
   - Note the current Actions spend: Settings → Billing → Usage (ci.yml ~21 billable minutes per run).
2. **Flip:** Settings → General → Danger Zone → Change visibility → Private.
3. **After:**
   - Settings → Actions → General → "Fork pull request workflows": leave **off** (forks of a private repo
     must not run on the box).
   - Settings → Actions → General → Workflow permissions: "Read repository contents" (the default the
     workflows already assume).
   - Settings → Actions → Runners: no runner yet.
   - `gh api repos/kuramach/pactlab --jq .private` prints `true`.
   - On GitHub-hosted runners a private repo bills minutes beyond the plan's included minutes: section 4
     moves the heavy workflows off them.

**Record:** date of the flip.

## 3. The workflows: where each runs, and why

| Workflow | Runs on | Why |
|---|---|---|
| `ci.yml` | `PACTLAB_CI_RUNNER` (home) | Every push and PR: the bulk of the minutes. |
| `e2e-full.yml` | `PACTLAB_CI_RUNNER` (home) | Nightly full browser suite, two shards. |
| `integration-live.yml` | `PACTLAB_CI_RUNNER` (home) | Nightly read-only smoke against the public Kafka pair; no credentials beyond the job's own token. |
| `deploy.yml` | GitHub-hosted | Assumes AWS deploy roles by OIDC; the box never holds those credentials. Rare. |
| `site.yml` | GitHub-hosted | Publishes the site with AWS credentials. Rare. |
| `release.yml` | GitHub-hosted | Release tags and notes; rare and short. |
| `env-power.yml`, `env-power-idle.yml`, `wake.yml` | GitHub-hosted | Hibernate and wake AWS environments with AWS power roles. |
| `scorecard-refresh.yml` | GitHub-hosted | Monthly, Claude Code on Bedrock through an AWS role. |
| `triage-to-task.yml` | GitHub-hosted | A few seconds, on an approval label; writes to `main` with the job's own token. |
| `rinse-desktop.yml` | GitHub-hosted | Needs macOS and Windows runners and the signing identities. On a private repo macOS minutes bill at a multiple: dispatch it only for a release. |

How the switch works: the three home workflows say
`runs-on: ${{ fromJSON(vars.PACTLAB_CI_RUNNER || '"ubuntu-latest"') }}`. Unset, they run on GitHub as
before. Set to `["self-hosted","pactlab-home"]`, they run on the box. **Fallback when the box is down:**
delete the variable (Settings → Secrets and variables → Actions → Variables); queued jobs start on GitHub.

Three jobs on one box never collide: service containers publish on free host ports (each job reads its own
from `job.services`), and each runner instance has its own e2e ports in its `.env` (3410/4410, 3420/4420,
3430/4430). The testing principles hold unchanged: AI stays off in CI, and the e2e suite proves no model
was called.

## 4. Runner registration

After section 2.

1. Pick the current runner release at <https://github.com/actions/runner/releases>: note the version and
   the SHA-256 of `actions-runner-linux-x64-<version>.tar.gz` from the release notes.
2. On the box, signed in to `gh` as Kumar (a repository admin):
   `sudo scripts/home-server/register-runners.sh --version <x.y.z> --sha256 <sha256>`
3. GitHub → Settings → Actions → Runners shows `pactlab-home-1..3`, Idle.
4. Set the repository variable `PACTLAB_CI_RUNNER` to `["self-hosted","pactlab-home"]`
   (`gh variable set PACTLAB_CI_RUNNER --body '["self-hosted","pactlab-home"]'`).
5. Push a branch; `ci` runs on the box. **Record:** the run URL, green.
6. **The week of loop traffic.** Each weekday, note from the Actions tab: runs, the longest queue time and
   any job that waited more than 10 minutes. Three runners against ci.yml's three jobs per run should never
   queue more than one run deep at peak pace. **Record:** a row per day; the week's verdict.

Updating the runner: GitHub updates registered runners itself. To re-register (new box, a broken
instance), run step 2 again; `--replace` keeps the names. To remove a runner: on the box
`cd ~runner/actions-runner-<n> && sudo ./svc.sh stop && sudo ./svc.sh uninstall`, then remove it in
Settings → Actions → Runners.

## 5. The environments

### Secrets per environment (where each lives, never its value)

| Secret | Lives in | Made by |
|---|---|---|
| `DB_OWNER_PASSWORD`, `DB_PASSWORD`, `AUTH_TOKEN_SECRET` | `~envs/.config/pactlab/<env>.secrets.env` (0600, only `envs`) | `env.sh init <env>` (`openssl rand -hex 32`) |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | same file | Kumar: `aws iam create-access-key --user-name pactlab-home-<env> --profile pactlab-stage` |
| `DOCUMENT_BUCKET`, `DOCUMENT_KMS_KEY_ID` | same file | `PactlabHomeAccess` stack outputs |
| Optional provider keys (BoldSign sandbox, RentCast, …) | same file | as on AWS; names in `infra/home-server/env/secrets.env.example` |
| Tunnel credentials | `~envs/.config/pactlab/cloudflared/credentials.json` | `cloudflared tunnel create` (section 6) |
| `envs`' read-only deploy key | `~envs/.ssh/id_ed25519` | `ssh-keygen` on the box; public half added as a read-only deploy key (Settings → Deploy keys) |

The `runner` user cannot read any of these: both homes are 0700, nobody is in the `docker` group and each
user has its own rootless Docker (`box-check.sh` checks it). **No production credential is ever on the
box**: the AWS keys are for users in the stage account that can reach only their own bucket and key,
Claude on Bedrock and SES (`infra/cdk/test/home-server.test.ts`).

### The thin AWS layer (stage account)

All three home environments use the stage account: Bedrock is verified working there (which also
unblocks dev AI, blocked by the dev account's missing Bedrock enablement), it holds a verified `pactlab.ai`
SES identity, and one process can only use one set of AWS credentials.

1. From the Mac: `aws login --profile pactlab-stage`, then
   `pnpm --filter @pactlab/cdk exec cdk diff PactlabHomeAccess -c pactlab:home:account=<stage account id> --profile pactlab-stage`,
   review, and deploy the same way. The stack refuses live's account.
2. Per environment: `aws iam create-access-key --user-name pactlab-home-<env> --profile pactlab-stage`,
   pasted straight into that environment's secrets file on the box over SSH. Never into a file on the Mac,
   a chat or a commit. Rotate by creating a second key, swapping it in, then deleting the first.
3. SES: stage's account must have production access (or the recipients verified) for mail to arrive.

Not in the thin layer yet: the OAuth credential store (`CREDENTIAL_STORE`, Secrets Manager). Without it
Drive and OneDrive folder sources fail closed at home, as they do locally. Webhooks (SNS email events,
BoldSign, Telegram, Slack) cannot pass Cloudflare Access, so `EMAIL_EVENTS_TOPIC_ARN` is left unset at home.

### First start

As `envs` on the box (`sudo -iu envs`):

```bash
git clone git@github.com:kuramach/pactlab.git ~/src/pactlab   # or: env.sh init clones it
cd ~/src/pactlab
scripts/home-server/env.sh init dev       # then qa, stage; add the AWS values to each secrets file
# Pin CLOUDFLARED_VERSION in infra/home-server/env/edge.env (a reviewed commit), then:
scripts/home-server/env.sh edge
scripts/home-server/env.sh deploy dev     # origin/main by default
scripts/home-server/env.sh seed dev       # synthetic seed + demo organization
scripts/home-server/env.sh timers         # dev follows main every 5 minutes; nightly backups
scripts/home-server/env.sh status
```

Deploy rules (ADR 0019, unchanged): **dev** follows `main` automatically, any branch by hand;
**qa** deploys `main` only (`env.sh` refuses otherwise); **stage** any branch, and says so.
`env.sh deploy` builds that commit's images (x86_64) on the box, migrates as the schema owner, then
moves the services, and checks `/health` through Caddy. A failed migration stops it before any service
moves. Rollback: `env.sh deploy <env> <earlier sha>` (migrations are expand-only).

The box's own checkout (`~envs/src/pactlab`) is what the scripts and compose files run from: when a commit
changes `infra/home-server/` or `scripts/home-server/`, `git -C ~/src/pactlab pull --ff-only` it, then
`env.sh edge` (and redeploy, if the stack changed).

### Topology

Per environment: postgres and redis on a network with no route out; api and worker; web. Caddy (the ALB's
stand-in) sends `/v1/*` and `/health` to the API and the rest to web, exactly as the AWS listener rules.
The web server calls its API at its public address; inside the box that name points at Caddy, whose
internal CA the web server trusts, so server-side calls never meet Cloudflare Access.

## 6. Tunnel, DNS and Access

### Hostnames (deviation, for Kumar's review)

The brief names `dev.`, `qa.` and `stage.pactlab.ai`. Those hosts are the environment **site** copies today
(CloudFront, `PactlabXSite`), and every OAuth registration (Google, Microsoft, DocuSign, Slack, MCP
clients) names the **app** hosts. So the home environments take over `app.dev.pactlab.ai`,
`app.qa.pactlab.ai` and `app.stage.pactlab.ai`; the site copies stay on CloudFront. To use the bare names
instead, change `PACTLAB_HOST` in `infra/home-server/env/<env>.env`, the Caddyfile and the tunnel config,
and re-register the OAuth redirect URIs.

### Create the tunnel (once)

On the box as `envs` (with cloudflared installed for this one step, or `docker run cloudflare/cloudflared`):

1. `cloudflared tunnel login` (browser on the Mac via the printed URL).
2. `cloudflared tunnel create pactlab-home`; move the credentials JSON it writes to
   `~/.config/pactlab/cloudflared/credentials.json` (mode 0600).
3. `env.sh edge`. The tunnel shows Healthy in Zero Trust → Networks → Tunnels.

### DNS cutover (per environment, after it is green at home)

Tunnel hostnames need the `pactlab.ai` zone on Cloudflare. pactlab.ai's DNS is at Namecheap today and also
serves **live** (`app.pactlab.ai`, the site, SES DKIM and MX). Moving the zone is a live-affecting change,
so it is its own careful step, Kumar's:

1. Add `pactlab.ai` to Cloudflare (Free plan). Let it scan, then compare record by record with Namecheap's
   export. Every existing record, live's included, is **DNS only** (grey cloud): nothing about live changes.
   Keep the NS delegations of `app.dev`, `app.qa` and `app.stage` to their Route 53 zones (ADR 0063) as they
   are.
2. At Namecheap, switch the nameservers to Cloudflare's two. Wait for propagation; check
   `dig +short app.pactlab.ai`, the site, `dig mx pactlab.ai` and a DKIM record from outside.
3. **Per environment** (dev first, then qa, then stage), once its home stack is green:
   delete the NS records for `app.<env>` at Cloudflare, then
   `cloudflared tunnel route dns pactlab-home app.<env>.pactlab.ai` (a proxied CNAME to the tunnel).
   **Rollback:** delete that CNAME and restore the four NS records (Route 53 zone `app.<env>.pactlab.ai`).
4. HTTPS is Cloudflare's edge certificate, automatic. The home IP is never in DNS.

### Access policies

Zero Trust → Access:

| Access group | Members |
|---|---|
| `pactlab-owner` | `kumar@pactlab.ai` (and Kumar's Google identity) |
| `pactlab-testers` | the tester's allowlisted email(s) |

| Application (self-hosted) | Domain | Allow |
|---|---|---|
| Pactlab dev (home) | `app.dev.pactlab.ai` | `pactlab-owner` |
| Pactlab qa (home) | `app.qa.pactlab.ai` | `pactlab-owner`, `pactlab-testers` |
| Pactlab stage (home) | `app.stage.pactlab.ai` | `pactlab-owner`, `pactlab-testers` |

Identity: one-time PIN by email, and Google. Session duration: 24 hours. No Bypass rule anywhere.

**Adding a tester:** add their email to `pactlab-testers`. **Removing one:** remove the email, then Zero
Trust → Users → the person → Revoke sessions. Their Pactlab account (in the environment) is separate.

**Acceptance (Record):** the tester's identity reaches qa and stage and is refused at dev; Kumar reaches all three.

## 7. Operating

- `sudo scripts/home-server/box-check.sh`: everything, read-only.
- `sudo -iu envs ~/src/pactlab/scripts/home-server/env.sh status`.
- Logs: `sudo -iu envs` then `docker compose -p pactlab-<env> logs -f api` (or `worker`, `web`).
  Runner logs: `journalctl -u 'actions.runner.*'`.
- Backups: nightly `pg_dump` per environment, the last 7 in `~envs/backups/<env>`. Restore:
  `docker compose -p pactlab-<env> exec -T postgres pg_restore -U pactlab_owner -d pactlab --clean < <dump>`.
  Off-box copies are a follow-up.
- Disk: `docker system df` as each user; CI's images and build cache are pruned with `docker system prune`
  as `runner` when the disk passes 70%.

### Reboot test (acceptance)

`sudo reboot` (or pull the cord). Without touching anything, `sudo scripts/home-server/box-check.sh`
within 10 minutes prints only `ok` lines: three runners Idle in GitHub, three environments' `/health` OK.
**Record:** date, minutes to all-ok.

### Acceptance runs (Record each)

- A document Q&A in home dev answers with a citation (Bedrock through the stage account).
- An email from home dev (a sign-in code) arrives through SES.

## 8. T-157 log triage for dev, qa and stage: retired

The pre-production triage Lambdas (dev account for dev and qa, stage account for stage) read each
environment's CloudWatch log group. At home, logs stay in Docker on the box; nothing reaches CloudWatch,
so there is nothing for them to sweep, and once the AWS stacks hibernate they already skip those
environments (ADR 0063). Rebuilding them on the box would mean AWS keys with Logs, Bedrock and a GitHub
write token on the box for three non-live environments. **Retired for dev, qa and stage** (reason above);
home failures still reach the in-app bug inbox (spec §28), which every environment runs. `logTriage` is
removed from `infra/cdk/config/{dev,stage}.ts` in the destroy step (section 9). **Live triage (T-150) is
untouched.**

## 9. AWS dev, qa and stage: pause, then (only on Kumar's go) destroy

**Pause** (this task): once traffic is home, the AWS environments get no requests and hibernate themselves
after 3 idle hours (ADR 0063). Confirm, or do it at once, with `scripts/env-hibernate.sh <env>`.

Projected saving (ADR 0063's estimates): paused, dev and qa about $54/month and stage about $82/month
before database storage, the NAT instance and backups; hibernated, about $9–15 each. That is roughly
$150–180/month down to $27–39 for the three. Destroyed, only the thin layer remains (`PactlabHomeAccess`:
three KMS keys at $1/month each, S3 storage and per-use Bedrock and SES).

| | Before (month) | After idle-pause (month) | Source |
|---|---|---|---|
| dev + qa (dev account) | **Record** | **Record** | Cost Explorer, linked account, monthly |
| stage (stage account) | **Record** | **Record** | Cost Explorer |
| Thin layer (Bedrock, SES, S3 for home) | — | **Record** | Cost Explorer, `pactlab:component=home-access` |

**Destroy: awaiting Kumar's explicit go.** Not done by this task. When given, per environment: a final
snapshot, `cdk destroy` of `Pactlab<Env>` (and `PactlabNonliveBase` after dev and qa), retained buckets
and keys kept or emptied on purpose, `logTriage` removed from the configs (section 8), and the destroy
recorded here with the date and the next month's bill.
