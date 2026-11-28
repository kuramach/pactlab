# ADR 0069: LINE for Japan: LINE Login then the friend step, content-free bilingual pushes, stopped at the free allowance (T-182)

**Status:** accepted for the build (Kumar, 2026-11-26: *"Line for Japan."*). Off by default: nothing is sent until Kumar sets up the LINE provider, Official Account and Login channel (`docs/runbooks/contact-channels.md`). Extends ADR 0064 (contact channels) and ADR 0066 (urgent alerts).

## Context
- Japan is a target market, and LINE is its main messaging app. LINE's Messaging API reaches only people who have added the official account as a friend, and identifies them by a per-provider user id.
- The free plan (コミュニケーションプラン) includes 200 push messages a month and allows no extra messages; paid plans start at ¥5,000 a month (runbook, checked 2026-11-28). A paid plan is a paid dependency (CLAUDE.md).

## Decision
1. **Same table, same rules.** A LINE link is a `user_contact_channels` row (kind `LINE`, handle the user id `U` + 32 hex digits), RLS by user and organization, every change audited (`contact.line_connected`, `_disconnected`, `_stopped`). It joins `ALERT_CHANNELS`, so the T-146 per-person cap, the 15-minute fold, quiet hours and per-channel choices apply unchanged.
2. **Linking: LINE Login, then the friend step, and only after both.** Connect LINE starts a single-use, 10-minute verification (only the state token's hash stored); the PKCE verifier and the nonce are derived from the state with the server's key, so nothing else is stored. The callback (`/settings/profile/line`, a web route that passes code and state to the API server-side) exchanges the code, verifies the ID token with LINE (`/oauth2/v2.1/verify`, audience and nonce checked again) and reads the friendship status (`/friendship/v1/status`). A friend already: linked. Not yet: the user id waits on that verification row for 15 minutes, and the account's `follow` webhook for that user id completes the link. A follow alone never links anyone. `bot_prompt=aggressive` shows the add-friend screen during login, so most people finish in one pass.
3. **Webhook:** `POST /v1/webhooks/line`, read raw; `x-line-signature` (base64 HMAC-SHA256 of the body with the channel secret) checked in constant time, else 403. `unfollow` (LINE's event for a block) ends the link and any waiting verification at once.
4. **Sending:** one text bubble per alert, the shared `channelMessage` words prefixed "Pactlab:", in Japanese for a reader known to read it and otherwise English then Japanese (`bilingualChannelMessage`), with the inbox link only. The delivery id is the `X-Line-Retry-Key`, so a retried push never goes twice. No pact name, party, amount or document can enter: the words take only a link.
5. **The monthly cap is Pactlab's own.** Pactlab counts its LINE sends per calendar month (Japan time) and stops at `LINE_MONTHLY_MESSAGE_CAP` (default 200, the free allowance), and also at LINE's reported limit and its 429 "monthly limit". Past it: no LINE send (the claim is recorded as failed, `LineMonthlyLimit`), the act-now email still goes, and the operator console shows "LINE monthly allowance reached" (`GET /v1/admin/line-allowance`, operators only, counts only).
6. **Seam:** `LineChannel` in `@pactlab/connectors` with `LineApi` (live) and `FixtureLine` (tests, local runs, `CONTACT_CHANNELS=fixture`). Endpoints, headers, events and limits were checked against developers.line.biz and LINE's OpenAPI specs on 2026-11-28.
7. **Personal data:** the LINE user id is never returned in a response, logged, put in an error or fixture, or sent to a model; the runtime role cannot read waiting verifications. Tests check logs and the AI gateway.
8. **Branding:** the Official Account's name **Pactlab**, the icon the emails use, and the status message `Test the pact before you sign it.`, set in LINE Official Account Manager (runbook checklist).

## Consequences
- Japanese wording is machine-made and awaits native review; until the person's language is stored (T-172b) messages are bilingual.
- Disconnecting sends no goodbye on LINE (it would spend the allowance).
- **Migration** `20270127000000_line_channel` is expand-only (wider CHECKs, an index, new functions). Rollback in its header.
- **Follow-ups outside T-182's paths:** `LINE_*` into `messagingEnvSchema` (`packages/config`) and `.env.example`; the `pactlab/<env>/messaging/line` secret and task wiring in `infra/cdk`; LINE in the admin's masked member list (a new admin-list function).
