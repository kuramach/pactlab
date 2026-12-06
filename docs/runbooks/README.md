# Runbooks

Operator procedures for the design-partner pilot. Each pilot control in
**Settings → Pilot controls** (`apps/web/app/(app)/settings`) links to one of
these files; a control marked _gap_ names the follow-up it needs.

Start with [pilot-controls.md](pilot-controls.md): the end-to-end description
of what a pilot partner gets, which controls protect them, and how we roll back.

| Runbook                                                              | Use when                                              |
| -------------------------------------------------------------------- | ----------------------------------------------------- |
| [pilot-controls.md](pilot-controls.md)                               | Describing, starting or pausing a pilot               |
| [deploy.md](deploy.md)                                               | Any stage or production release                       |
| [rollback.md](rollback.md)                                           | A release, migration, flag or infra change misbehaves |
| [hibernate.md](hibernate.md)                                         | Hibernating or waking dev, qa or stage (near-zero cost when unused) |
| [aws-cost-down.md](aws-cost-down.md) | Why env-power-idle failed, stage sizing, November cost split (T-216) |
| [home-server.md](home-server.md)                                     | The home box: CI runners, dev/qa/stage at home, tunnel, testers |
| [recovery-drill.md](recovery-drill.md)                               | Scheduled backup-restore drill, or real data loss     |
| [penetration-test-checklist.md](penetration-test-checklist.md)       | Before the pilot opens and after major changes        |
| [sso-setup.md](sso-setup.md)                                         | Onboarding a pilot organization's identity provider   |
| [access-review.md](access-review.md)                                 | Monthly membership review                             |
| [audit-export.md](audit-export.md)                                   | A partner or auditor requests audit evidence          |
| [retention.md](retention.md)                                         | Retention questions, purge requests, legal hold       |
| [metering.md](metering.md)                                           | Per-deal AI usage questions                           |
| [marketing.md](marketing.md)                                         | Guide requests, nurture email, the audience pages; turning marketing on |
| [support-chat.md](support-chat.md)                                   | The help chat: setup, what it knows, a wrong answer   |
| [connector-outage.md](connector-outage.md)                           | A provider (Stripe, GitHub, VDR) is failing           |
| [mcp-evidence-servers.md](mcp-evidence-servers.md)                   | Approving, connecting or adding an MCP evidence server |
| [property-management-connectors.md](property-management-connectors.md) | Multifamily: Buildium as a verified source, exports from AppFolio, Yardi, RealPage and Entrata, partner programs |
| [query-performance.md](query-performance.md)                         | The index audit or the nightly benchmark failed; adding an index on live |
| [stuck-queue.md](stuck-queue.md)                                     | Jobs not progressing or piling into dead-letter       |
| [failed-scan-cleanup.md](failed-scan-cleanup.md)                     | A scan workspace may not have been destroyed          |
| [malware-scanning.md](malware-scanning.md)                           | Uploads stuck in "Checking for malware…", a blocked file, GuardDuty setup and prices |
| [suspected-cross-tenant-access.md](suspected-cross-tenant-access.md) | Any hint that one tenant saw another's data           |
| [invalid-ai-citations.md](invalid-ai-citations.md)                   | AI output cites something that does not resolve       |
| [rinse.md](rinse.md)                                                 | Pactlab Rinse: status, connecting a rinsed folder, a refused manifest |
| [verified-sources.md](verified-sources.md)                           | QuickBooks, Xero, NetSuite, HubSpot and Salesforce verified sources: connecting, forensics and what each check means, Stripe triangulation, the cooked-books demo, closed-won checks, failed pulls, revoking |
| [search-consoles.md](search-consoles.md)                             | Verifying pactlab.ai in Google and Bing, submitting the sitemap |
| [site-analytics.md](site-analytics.md)                               | Turning on or checking the marketing site's Cloudflare Web Analytics |
| [document-retrieval.md](document-retrieval.md)                       | A question across a large data room missed or read only part of it |
| [object-store-exposure.md](object-store-exposure.md)                 | A bucket policy, ACL or presigned URL may expose data |
| [withdrawn-imports.md](withdrawn-imports.md)                         | A customer asks where their numbers went (withdrawn import) |
| [rentcast.md](rentcast.md)                                           | Setting, rotating or turning off the RentCast key (market rents) |
| [notifications.md](notifications.md)                                 | Someone was not told of a pact change, or emails failed |
| [chat-apps.md](chat-apps.md)                                         | Setting up Slack or Teams alerts, or a member gets none |
| [log-triage.md](log-triage.md)                                       | A triage digest (live, dev, qa, stage), an approved issue, the dev Bedrock flip, or pausing triage |
| [feature-requests.md](feature-requests.md)                           | Triaging feature requests from the help chat, approving one into a task, or a stuck approval |
| [currencies.md](currencies.md)                                       | Adding a currency, or an import refused for its currency |

## Conventions

- Every command names exactly one AWS profile (`pactlab-dev`, `pactlab-qa`,
  `pactlab-stage`, `pactlab-prod`) and starts with
  `aws sts get-caller-identity --profile <profile>`.
- Local `pactlab-stage` and `pactlab-prod` sessions are read-and-plan only.
  Nothing in these runbooks deploys stage or production from a laptop.
- Never paste secrets, tokens, document text, source code or compensation data
  into tickets, chat or these files. Reference request ids and audit event ids.
- Record every incident action with UTC timestamps in the incident ticket.
