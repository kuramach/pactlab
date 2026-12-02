# Plan: a public sample deal the site opens in one click (T-214d2, part 2)

**Status:** proposed, waiting on Kumar. Nothing here is built. It is an auth and product decision (CLAUDE.md: plan before auth changes).

## Where things stand
- The Try pages' **Open the sample deal** button and the industry pages' **Try the sample deal** link open the fictional company's files on GitHub (`TRY_PACKS[].folderUrl`, `apps/site/lib/try.ts`).
- The app has no public pact. Demo links are operator-granted (ADR 0028):
  - five pooled demo organizations;
  - a magic link per share, for 1 day to 1 week;
  - outward actions refused;
  - the slot is rebuilt when the share ends.

## What the site needs
One click from `/try/<pack>` lands on that pack's demo pact, already populated (the same data the site screens show), with no sign-up and no code.

## Options

### A. A read-only public sample organization (recommended)
- **The organization:** one more `created_via = DEMO` organization, "Pactlab Sample (synthetic)", with one pact per released pack. It is built by `runDemoOrg` and rebuilt nightly by the existing sweep.
- **The link:** a fixed public link per pack, `/sample/<pack>`, which signs in as a **read-only sample viewer**:
  - a new session kind, `SAMPLE`;
  - role `viewer` on the sample organization only.
- **What the session may not do:**
  - Every write is refused (422 `SAMPLE_READ_ONLY`), checked in the auth guard like `@NoDemo()` but for all mutating routes. This includes AI calls, which cost money and could be used to inject content.
  - Each session lasts 2 hours.
  - Sessions are rate-limited per IP at sign-in.
- **Why:**
  - Nothing a visitor does persists or reaches anyone else, so sharing it publicly is safe.
  - Tenancy stays as it is: RLS on one organization, with no cross-tenant path.
- **Cost:**
  - a migration (the session kind and the sample org's fixed ids);
  - a new guard rule;
  - an ADR;
  - allow and deny tests for every write route under the sample session;
  - abuse limits at the sign-in route.

### B. Self-serve ADR 0028 shares
- **How it works:** the site's button takes a free pool slot and issues a 1-day share automatically.
- **Against:**
  - Five slots run out under any real traffic.
  - Visitors can write, so one visitor's edits are visible to the next until the reset.
  - It turns an operator decision into an anonymous one.

### C. Keep GitHub, add a recorded walkthrough
- **How it works:** no auth change; the button stays on the files, with a short product video beside it.
- **Against:** it is not "the sample deal itself".

## Recommendation
Option A. If Kumar approves, the work splits into two tasks:
1. **API/db/web:**
   - the `SAMPLE` session, the read-only guard and the `/sample/<pack>` route;
   - the sample organization in the seed and the sweep;
   - the ADR;
   - allow and deny tests.
2. **Site:** point the Try button and the industry pages' **Try the sample deal** at the app's `/sample/<pack>`. Keep the GitHub folder as the secondary **The files** link.

## Questions for Kumar
1. Read-only for visitors, or should they be able to try one write (for example, accept a finding) on a per-session copy?
2. Should the AI answer anything in the sample (fixture answers only), or should it be off?
3. Session length, and a per-IP limit you are comfortable with.
