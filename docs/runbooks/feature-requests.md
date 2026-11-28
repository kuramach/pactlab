# Feature requests from the help chat (T-176)

A visitor or signed-in user confirms a feature request in the help chat; it becomes a **proposal**. Nothing becomes a build task unless Kumar approves it (ADR 0070).

## Triage (operator console → Feature requests)
- The queue lists proposals with source (site/app), page, locale, supporters and a suggested duplicate. Filter by status; search covers the wording and decline reasons, so a repeat request finds the earlier decision.
- **Merge** (only on a suggested duplicate, only when you confirm): the duplicate's requesters join the surviving proposal.
- **Decline** (optional reason), **Request info** (emails the question; the requester's answer in the app reopens it; a site visitor's emailed answer is recorded with **Reopen**).
- **Approve**: edit model, context, lane, touches and needs (first guess from where it was asked), then **Open the issue on GitHub** and submit it as yourself. The `triage-to-task` workflow writes `tasks/ready/T-nnn.md` (with `Origin: feature-request <id>`) and tells the console; until then requesters see "In triage". With no callback configured, use **Record task**.
- After the PR: **Task and release** saves the PR and the What's-new link; ticking *shipped* emails the requesters once.

## Setup
- API: `FEATURE_REQUEST_TASK_REPOSITORY=owner/repo` (enables the approve link), `FEATURE_REQUEST_CALLBACK_SECRET` (random, 32+ chars).
- GitHub: repository variable `FEATURE_REQUEST_CALLBACK_URL` = `https://<api>/v1/public/feature-requests/task-filed` and secret `FEATURE_REQUEST_CALLBACK_SECRET` (same value). Labels `feature-request` and `triage-approved` must exist (the approve link applies them; `TRIAGE_APPROVERS` still decides who may file).
- Without the callback or repository settings everything works by hand (paste the issue text; Record task).

## Troubleshooting
- Proposal stuck in "approved, task not filed yet": the issue was not opened, the workflow failed (Actions → triage-to-task), or no callback is set; use **Record task** with the id the workflow commented on the issue.
- A site request is rejected with `REQUEST_REJECTED`: the spam screen (too short, more than one link, repeated text, spam phrases) or the per-address limit; the visitor may rephrase.
- Requester emails are best effort; a failed email never undoes a decision (see the logs: `feature_request.email_failed`).
