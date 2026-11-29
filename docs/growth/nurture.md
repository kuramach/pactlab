# Nurture: the trigger map (T-088)

The copy lives in one place, [`apps/api/src/leads/nurture.ts`](../../apps/api/src/leads/nurture.ts) (typed data, tested); this page is the map of when each email goes and what stops it. Design: [ADR 0077](../adr/0077-marketing-leads-and-nurture.md). Switches: [docs/runbooks/marketing.md](../runbooks/marketing.md).

```text
Site form (/for/<segment>)  ──►  app /guides/request  ──►  POST /v1/leads (202)
        │  honeypot filled → nothing          rate limited → nothing (same answer)
        ▼
Confirmation email (the only one before consent): "Confirm and download"
        │  no click in 7 days → the request is deleted
        ▼
/guides/confirm/<token> → button → download + "Run a pact"
        │  nurture on (MARKETING_ENABLED, MARKETING_POSTAL_ADDRESS, a sender)?  no → nothing more, ever
        ▼
Day 0 ──► Day 3 ──► Day 7 ──► Day 12 ──► Day 18 ──► done
  email 1    email 2    email 3    email 4     email 5
```

| Step | Due | PE (guide: Pre-Diligence Screening Checklist) | Corp dev (guide: Post-Close Asset Preservation Guide) | Founders (guide: Raise Readiness Checklist) |
|---|---|---|---|---|
| 1 | At confirmation (next sweep) | The guide, and the verdict a screen ends in | The guide, and the three registers | The guide, and who is asking |
| 2 | +3 days | Red flags become claims | One register, three phases | The deck is the claim |
| 3 | +7 days | Citations and a reviewer | Said versus observed | The pool shuffle, in shares |
| 4 | +12 days | From a finding to a deal term | Watch items have dates | Competing offers, side by side |
| 5 | +18 days | Red lines on every deal | What lapsed starts the next diligence | Run the investor's pass first |

Every email ends at **Run a pact** (`/try`), and the first also links the guide.

## What every email carries

- `List-Unsubscribe: <https://…/v1/leads/unsubscribe/<token>>` and `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058).
- An unsubscribe link in the text and the footer (the app's `/guides/unsubscribe/<token>`).
- The postal address (`MARKETING_POSTAL_ADDRESS`).
- Why it was received: "you asked for a guide on pactlab.ai and confirmed your address".

## What stops a series

| Event | Effect |
|---|---|
| Unsubscribe (page or one-click) | At once: no more email, address and name blanked; never restarted, even by a new request |
| Address on the do-not-send list (hard bounce, complaint) | The series stops without sending |
| SES refuses the address | The series stops |
| Any other send failure | The email is retried after a 10-minute lease |
| The postal address is removed | Nothing is sent from the next sweep; due emails wait |
| `MARKETING_ENABLED` off | No new leads and no nurture email (sending needs both switches); confirmations, downloads and unsubscribes still work |

## Timing rules

- The sweep runs every 10 minutes in every API task; a lease keeps two tasks from sending the same email.
- The gap between emails is kept even after a pause: email *n+1* is due a full gap after email *n* actually went out.
- A lead confirmed while nurture was off is never started later.

## Changing the copy

Edit `nurture.ts`; keep five steps per segment, one real product truth per email, no customers, results or numbers, and the last paragraph pointing at the demo. `apps/api/src/leads/leads.api.test.ts` checks the order, links, headers and postal address. Update the step titles in the table above in the same PR.
