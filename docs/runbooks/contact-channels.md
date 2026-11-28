# Contact channels: email, Telegram, LINE and WhatsApp (T-180, ADR 0064; LINE T-182, ADR 0069)

Everything here is off by default. Agents never set these values or touch AWS; these are Kumar's steps.

## What people see
- **Settings → Your profile** (`/settings/profile`): name, email (verified), Telegram, LINE, WhatsApp, each with its verified state; a test message and disconnect per channel.
- **Banner** on every page until the person has a verified email.
- **Admins** see members' contact details masked on the same page; every view is audited (`contact.admin_viewed`).

## Email
- Nothing to set up: codes and notices go through the branded SES sender.
- **Auth0 / SSO:** the email is read from `https://<AUTH0_DOMAIN>/userinfo` with the person's own access token, and stored only when `email_verified` is true. If Auth0 people still have no email after signing in:
  1. Check the web app requests scope `openid profile email` (the SDK default; `AUTH0_*` in the web's environment).
  2. Check the connection marks addresses verified (Auth0 dashboard → the user → `email_verified`). Enterprise connections often send `email_verified: false` unless configured; the person can still add one by code.
  3. Auth0's `/userinfo` is rate-limited per user; Pactlab asks at most once per 10 minutes while a person has no address.

## Telegram (free)

**The short way:** after creating the bot in BotFather, run `scripts/channel-key.sh live telegram`. It stores the token and username, generates the webhook secret, names the bot, sets its description and webhook, and restarts the API. Steps 3 and 4 below are what it does.
1. **Create the bot:** in Telegram, open `@BotFather` → `/newbot`. Name: `Pactlab`. Username: e.g. `PactlabBot` (must end in `bot`). Keep the token BotFather gives you; never paste it in chat or a ticket.
2. **Picture:** `@BotFather` → `/setuserpic` → choose the bot → send `apps/api/assets/brand/pactlab-icon.png` (the icon the emails use; never a new drawing).
3. **Store the three values** in the environment's Secrets Manager secret `pactlab/<env>/messaging/telegram` (T-146; one JSON secret, every field `unset` until set), then restart the API (`aws ecs update-service … --force-new-deployment`, or the next deploy). The fields map to:
   - `TELEGRAM_BOT_TOKEN`: from BotFather;
   - `TELEGRAM_BOT_USERNAME`: without `@`;
   - `TELEGRAM_WEBHOOK_SECRET`: generate with `openssl rand -base64 48 | tr -d '=+/' | cut -c1-64` (letters and digits only).
   All three or none: a partial set stops the API at startup. To write them without the values reaching a command line (signed in with `scripts/aws.sh login`):
   ```bash
   read -rs TOKEN; read -r USERNAME; read -rs SECRET
   jq -n --arg t "$TOKEN" --arg u "$USERNAME" --arg s "$SECRET" '{token:$t, username:$u, webhookSecret:$s}' \
     | aws secretsmanager put-secret-value --secret-id pactlab/<env>/messaging/telegram --secret-string file:///dev/stdin --query VersionId --output text
   unset TOKEN SECRET
   ```
4. **Profile and webhook** (once, after deploy), from a machine with the token, in a shell that does not log history:
   ```bash
   TOKEN=...; SECRET=...; HOST=app.pactlab.ai
   curl -s "https://api.telegram.org/bot$TOKEN/setMyName" -d name=Pactlab
   curl -s "https://api.telegram.org/bot$TOKEN/setMyDescription" --data-urlencode "description=Test the pact before you sign it. Pactlab tells you here when a pact needs you, with no deal details."
   curl -s "https://api.telegram.org/bot$TOKEN/setMyShortDescription" --data-urlencode "short_description=Test the pact before you sign it."
   curl -s "https://api.telegram.org/bot$TOKEN/setWebhook" -H 'content-type: application/json' \
     -d "{\"url\":\"https://$HOST/v1/webhooks/telegram\",\"secret_token\":\"$SECRET\",\"allowed_updates\":[\"message\",\"my_chat_member\"]}"
   curl -s "https://api.telegram.org/bot$TOKEN/getWebhookInfo"
   ```
   Each answers `{"ok":true,...}`. The same calls are `TelegramBotApi.setProfile` and `setWebhook` in `@pactlab/connectors`.
5. **Check:** Your profile → **Connect Telegram** → Start in the chat → "Pactlab: You are connected." → **Send a test message**.
- **Rotating:** BotFather `/revoke` gives a new token; set it, redeploy. A new webhook secret needs `setWebhook` again.
- **Turning off:** set the three fields back to `unset` and restart the API; `deleteWebhook` on the bot. Linked channels stay recorded but nothing is sent.

## LINE (free allowance only, for Japan)

**The short way:** after creating the two channels below, run `scripts/channel-key.sh live line`. It stores the five values in `pactlab/<env>/messaging/line`, which the API now reads, and restarts it.
LINE is the main messaging app in Japan. Pactlab pushes a content-free alert (English and Japanese, "Pactlab:" first, a link to the inbox) to people who connected LINE on their profile and added the Pactlab Official Account as a friend.

### Cost (checked 2026-11-28)
From LINEヤフー for Business, `https://www.lycbiz.com/jp/service/line-official-account/plan/`, and `https://developers.line.biz/en/docs/messaging-api/pricing/`:

| Plan | Monthly fee | Messages included a month | Extra messages |
|---|---|---|---|
| コミュニケーションプラン (Communication) | ¥0 | 200 | not allowed |
| ライトプラン (Light) | ¥5,000 excl. tax | 5,000 | not allowed |
| スタンダードプラン (Standard) | ¥15,000 excl. tax | 30,000 | ¥3 each up to 200,000 a month, ¥2.5 above (excl. tax; from 2026-10-01, `https://www.lycbiz.com/jp/news/line-official-account/20261001/`) |

- Push, multicast, broadcast and narrowcast count; replies do not. One push to one person is one message. Pushes to people who blocked the account are not counted.
- New accounts start on the Communication plan. **Pactlab stays on it.** Any paid plan is a paid dependency and needs Kumar's approval recorded here first.

> Paid plan approval: _not given_ — date, plan, monthly cap, and who.

### The monthly cap
- Pactlab counts its own LINE sends each calendar month (Japan time) and stops at `LINE_MONTHLY_MESSAGE_CAP` (default **200**, the free allowance). It also stops at the limit LINE reports (`GET /v2/bot/message/quota`, `/quota/consumption`), and when LINE answers 429 "You have reached your monthly limit."
- Past the cap: no LINE send; the act-now email and the inbox still carry every item; a test message says the allowance is used up; and **Operator console → Health** shows "LINE monthly allowance reached" with the counts. It clears on the 1st.
- Only raise `LINE_MONTHLY_MESSAGE_CAP` after a paid plan is approved above.

### One-time setup (Kumar)
1. **Provider:** LINE Developers console (`https://developers.line.biz/console/`) → create a provider named `Pactlab`. Both channels below must be under this provider: LINE user ids are per provider.
2. **Official account and Messaging API channel:** create the LINE Official Account (Communication plan), then enable the Messaging API for it under the `Pactlab` provider.
   - **Branding** (LINE Official Account Manager → ビジネスプロフィール → プロフィール情報設定): account name **Pactlab**; profile image `apps/api/assets/brand/pactlab-icon.png` (the icon the emails use; never a new drawing); status message (60 characters at most) `Test the pact before you sign it.`
   - **Webhook:** Messaging API tab → Webhook URL `https://<host>/v1/webhooks/line` → Verify (Pactlab answers 200 to LINE's empty check) → turn **Use webhook** on. Turn auto-reply and greeting messages off (Pactlab sends none; they would confuse people).
   - Note the **channel secret** (Basic settings) and issue a **long-lived channel access token** (Messaging API tab). Note the account's **basic id** (`@…`).
3. **LINE Login channel** under the same provider: app type Web; callback URL `https://<host>/settings/profile/line`; scopes `profile` and `openid`. Link the official account (Basic settings → "Linked LINE Official Account") so `bot_prompt` shows the add-friend screen. Note the **channel id** and **channel secret**. Publish the channel.
4. **Store** in the environment's secrets, then restart the API. All five or none (a partial set stops the API at startup):
   - `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_CHANNEL_SECRET` (Messaging API);
   - `LINE_LOGIN_CHANNEL_ID`, `LINE_LOGIN_CHANNEL_SECRET` (LINE Login);
   - `LINE_BASIC_ID` (with the `@`);
   - optional `LINE_MONTHLY_MESSAGE_CAP` (leave unset: 200).
   These are read by `apps/api/src/contacts/channels-config.ts`. Stored in `pactlab/<env>/messaging/line`, read by the API (`scripts/channel-key.sh <env> line`).
5. **Check:** Your profile → **Connect LINE** → sign in → add Pactlab as a friend → back on the profile it says Connected → **Send a test message** (English and Japanese). Block the account in LINE: the profile shows LINE as not connected at once (`contact.line_stopped`).

### Translation
The Japanese wording (`CHANNEL_WORDS.ja` in `packages/domain/src/contacts/index.ts`) is machine-made. Before Japanese launch a native speaker reviews it, as for the site (`docs/runbooks/site-translations.md`). Until a person's language is stored (T-172b), LINE messages carry English then Japanese.

### When something is wrong
- **"LINE is not set up":** the five `LINE_*` values are not set in this environment.
- **Login comes back with "did not finish":** check the Login channel's callback URL is exactly `https://<host>/settings/profile/line`, and that the channel is published.
- **Signed in but never Connected:** the person did not add the account as a friend within 15 minutes, or the webhook is off or failing verification (wrong `LINE_CHANNEL_SECRET`). They press Connect LINE again.
- **Never** copy a LINE user id into a ticket, log or chat. Use the person's Pactlab user id.

## WhatsApp (paid per message: needs Kumar's approval first)
**Do not enable until the approval line below is filled in and committed.**

> Approval: _not given_ — date, rates accepted (per market, from Meta's rate card), and who.

1. **Rates:** download the current rate card (Meta developer docs → WhatsApp → Pricing → "Rate cards and volume tiers", CSV or PDF, in USD/GBP/EUR/INR). Record here the utility and authentication rates for: North America (US), United Kingdom, Germany, France, India, Rest of Asia Pacific (Japan). Pactlab sends one authentication message per number verification and one utility message per "act now" event. Since 2026-10-01 utility messages inside an open service window are charged too.
2. **Business verification (Kumar):** Meta Business Suite → Security Centre → verify the business (legal name, address, documents). Then WhatsApp Manager → add a phone number that is not on a personal WhatsApp account.
3. **Business profile:** WhatsApp Manager → the number → Profile: display name `Pactlab` (Meta reviews it), profile photo `apps/api/assets/brand/pactlab-icon.png`, about `Test the pact before you sign it.`, website `https://pactlab.ai`.
4. **Templates** (WhatsApp Manager → Message templates), language English:
   - `pactlab_verify`, category **Authentication**, copy-code button (Meta's fixed text "<code> is your verification code."), code expiry 10 minutes;
   - `pactlab_act_now`, category **Utility**, body `Pactlab: A pact needs you. Open Pactlab to see what: {{1}}`;
   - `pactlab_test`, category **Utility**, body `Pactlab: This is a test message. Notifications will arrive here, with no deal details. {{1}}`.
   The bodies must stay word for word the shared template (`channelMessage` in `@pactlab/domain`).
5. **App and webhook:** in the Meta app (Developers → your app → WhatsApp): note the phone number id and the app secret; create a system-user access token with `whatsapp_business_messaging`. Webhook URL `https://<host>/v1/webhooks/whatsapp`, a verify token you generate (`openssl rand -hex 32`), subscribe to `messages`.
6. **Set:** `WHATSAPP_ENABLED=true`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, and `WHATSAPP_API_VERSION` (default `v27.0`). Missing any with `WHATSAPP_ENABLED=true` stops the API at startup.
7. **Check:** Your profile → WhatsApp → number, consent, code → **Send a test message**. Reply `STOP` from the phone: the channel ends at once (`contact.whatsapp_stopped` in the audit log).
- **Turning off:** `WHATSAPP_ENABLED=false` and redeploy.

## Slack and Microsoft Teams
See `docs/runbooks/chat-apps.md` (T-181, ADR 0065).

## Local runs and tests
- `CONTACT_CHANNELS=fixture` (never in production) runs every channel, LINE included, with the fixture adapters: nothing leaves the machine.
- CI never calls Telegram, LINE or Meta: tests use the fixtures and stubbed responses shaped from the official docs.

## When something is wrong
- **"Telegram is not set up":** the three `TELEGRAM_*` values are not set in this environment.
- **Links say "expired or already used":** the link lasts 10 minutes and works once; connect again.
- **Messages stopped arriving:** the person blocked the bot or sent `/stop` (Telegram), or replied STOP (WhatsApp). They reconnect from their profile.
- **Never** copy a chat id, number or address into a ticket, log or chat. Use the person's user id.
