# Provider brand assets (T-203)

Every logo and button here belongs to its owner. Pactlab uses them only to show what a person is connecting, per each provider's guidelines (the URL and date checked are in `brands.ts`); this use does not imply any endorsement.

## What is stored

- **Single-colour logos** (GitHub, Telegram, WhatsApp, Box, Jira, Stripe, QuickBooks, Xero, HubSpot): the SVG paths from simple-icons 16.35.0. The simple-icons data is CC0 1.0; the trademarks are not, and remain their owners'. Each path's `source` in simple-icons is the provider's own brand or press page. Drawn unaltered, in the provider's colour or in black/white where its guidelines allow (GitHub).
- **The Microsoft logo:** four squares (`#F25022`, `#7FBA00`, `#00A4EF`, `#FFB900`), 10 px with a 1 px gap on 21 px, as the Sign in with Microsoft branding guidelines specify.

## Not stored, and why

| Provider | Why no logo | Shown instead |
|---|---|---|
| Slack | Slack asked simple-icons to remove its logo; it comes only from Slack's media kit | "Add to Slack" in the published colours |
| Microsoft Teams, OneDrive | The product logos are not offered for third-party buttons | Sign in with Microsoft (Microsoft logo) to sign in; otherwise the name |
| Google Drive, Google Maps | Full-colour logos only; must be used as downloaded, never in one colour | The name |
| LINE | The LINE Login button's icon is part of LINE's button template | "Log in with LINE" / "LINEでログイン" in LINE green |
| Docusign | Logos need a Brand Asset Licence Request | The name |
| NetSuite | Oracle logos need Oracle's written authorization | The name |
| Salesforce | Logos only from official files under a partner agreement | The name |
| BoldSign, Buildium, RentCast, IMF | Guidelines not confirmed | The name |

## Official button images to store (follow-up)

These providers publish an official button image. Until the image is in this folder, `ProviderButton` draws only the published colours, wording and (where stored) logo, and marks the button `data-asset="pending"`. Download each from the provider's own page, store it here unchanged with its licence note, and set `asset.stored` to `true` in `brands.ts`.

- **Add to Slack**: https://api.slack.com/docs/slack-button
- **Sign in with Microsoft** (light and dark SVG): https://learn.microsoft.com/entra/identity-platform/howto-add-branding-in-apps
- **LINE Login button template**: https://developers.line.biz/en/docs/line-login/login-button/
- **Connect to QuickBooks** (base and hover; English and French; SVG): https://developer.intuit.com/app/developer/qbo/docs/go-live/publish-app/technical-requirements
- **Connect to Xero**: https://developer.xero.com/static/otherfiles/xero-app-partner-brand-guidelines.pdf
