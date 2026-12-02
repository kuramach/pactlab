# Property-management connectors (multifamily)

How a multifamily seller's property-management system reaches a pact (T-201, ADR 0078 addendum). The pull, provenance, forensics and staged disclosure are the verified-source machinery of T-200.

## What works today
| System | How | Trust level | State |
|---|---|---|---|
| Buildium | The seller's party connects it (`POST /v1/deals/:dealId/verified-sources/buildium`); Pactlab pulls server to server | 4 (5 once rent collected agrees with the owner's books) | Synthetic accounts (`briarwood-clean`, `briarwood-planted`) everywhere; a real account with a read-only API key where `BUILDIUM_LIVE` is on (live only, T-201b): see verified-sources.md, "Test with a real Buildium account". |
| AppFolio, Yardi, RealPage, Entrata, and Buildium without Premium | Standard report exports imported on Sources: rent roll, tenant ledger, GL (as the T-12) and delinquency. A person confirms the structure once; the format is saved and reused with no AI (ADR 0042). | 2 uploaded, 3 when carried in by Rinse | Works through the ordinary import. Recognised formats per platform wait on sanitized sample exports (T-201c). |

## Connecting a synthetic Buildium account
1. As the seller (a target contributor), `POST …/verified-sources/buildium` with `{ "account": "briarwood-planted" }` (or `briarwood-clean`), `via: "RINSE"` from Rinse.
2. For the books cross-check, also connect the owner's books: `POST …/verified-sources/quickbooks` with `{ "company": "briarwood-books" }`.
3. The deal team imports the seller's T-12 and occupancy history as usual, and the signed lease files go in the data room (for the synthetic accounts, `briarwoodLeaseFiles` in `apps/api/src/verified-sources/briarwood-lease-files.ts` writes them).
4. The deal team runs `POST …/verified-sources/:id/forensics`. The planted account drafts six findings (property added late, backdated leases, occupied units with no payments, clustered rent rises, rent collected not matching the books, and a concession in a signed lease file missing from the system); the clean account drafts none and reaches level 5.
5. Either side reads `GET …/verified-sources/:id/property-disclosure`; what the buyer sees follows the stage (teaser, NDA, LOI) and the seller's releases (`POST …/releases`, keyed by unit).

## What each check means
- **Property added late:** a property entered in the system within 90 days of the pull already holds leases that started more than 30 days before it was entered. A migration from another system does this honestly too: ask for the prior system's records.
- **Backdated leases:** five or more leases entered inside 14 days, each more than 60 days after its start date.
- **Occupied, no payments:** a unit marked occupied, on a lease at least 60 days old, with no payment in the last three calendar months.
- **Rent rises clustered before the sale:** 20% or more of active leases raised in the last 90 days, at least twice the average 90-day window of the year before.
- **Rent collected against the books:** month by month against an independent verified source's deposits, within 2%. Agreement is level 5.
- **Rent roll against the T-12, occupancy against the history:** reconcile (2%, 3 points) or draft. Uploads are not independent systems, so these never raise the level.
- **Lease files against the system (T-201d):** the signed residential lease files in the data room are read by fixed sentences (premises, term, monthly rent, rent concession), each quote verified on its page, and matched to the system's leases by per-pact unit key. Rent or dates that differ, or a concession the system is missing or records short, is a draft citing the lease file's clause. It counts leases and never names a tenant or a unit. A lease file the reader cannot read (no "The premises are Unit …" sentence, or a quote not on its page) is left out, not guessed: ask the seller for a clean copy.

## Tenant data
Tenant data is people data (rule 7). A record keeps a tenant's opaque reference and display name only; contact and payment details are never read from a response, and a property-management pull keeps each response's hash, not its body. Names reach the buyer only after the LOI, where the seller released them, and every such read is audited as `disclosure.unmasked_read`.

## Revoking
The seller revokes from Rinse or the pact (`POST …/revoke`). Later pulls are refused (`CONNECTION_REVOKED`); data pulled before then stays, labelled with the date.

## Partner programs (for Kumar)
### AppFolio Stack (the API is partner-only)
From appfolio.com/stack/partners (read 2026-11-29):
1. Apply at https://www.appfolio.com/stack/partner-application ("Apply Now" on the partners page).
2. AppFolio's initial review.
3. Approve and sign: complete AppFolio's security compliance questionnaire; once approved, sign AppFolio's terms of service and start the integration in its sandbox.
4. Final review and publish: after development and testing, the integration is listed in the AppFolio Stack marketplace.

Have ready: Pactlab's security posture (the trust page, the pen-test checklist), a description of the read-only data used (properties, units, tenants' lease dates, tenant ledgers, GL), and how tenant data is protected (above). After approval, file the level-4 AppFolio API connector (T-201e) and record the API's verified endpoints in ADR 0078's addendum.

### Others, for a later API slice
- **RealPage:** RealPage Exchange App Partner Program (realpage.com/exchange); vendors apply through https://developer.realpage.com/get-started/vendor. Buildium is a RealPage company.
- **Yardi:** an interface partnership program for vendors; yardi.com could not be read from the build environment, so check its terms in a browser.
- **Entrata:** a developer portal at https://developer.entrata.com (renders only in a browser); check its partner terms there.

### Buildium (open API, Premium plan)
No partner program is needed: the seller creates the key. To build the live adapter (T-201b), download Buildium's API reference from developer.buildium.com in a browser and record in ADR 0078: base URLs, the key headers, whether a key can be read-only per area, the GET endpoints for rentals, units, leases, lease transactions, tenants, GL and bank accounts, paging, rate limits and any API terms.
