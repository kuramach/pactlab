# ADR 0083: Pack lenses: selectable rule sets the PE firm picks, defaulted by the organization, overridden per pact with a reason (T-218)

**Status:** accepted for the build (Kumar, 2026-12-04: *"It should be designed with ideas for PE to pick what they want and what they don't want."*). Builds on ADR 0078 (pack modules) and ADR 0060 (Deal Criticals: org standards are pact defaults).

## Context
- The 2026-12 sweep adds 42 deal-shape-specific additions to the packs (T-219 onward): an ABS lens matters only on a securitization exit, a carve-out lens only on a perimeter deal, a ManCo lens only when the target is the operator. Firing all of them on every pact would bury users in irrelevant findings and evidence demands.
- Pack modules (ADR 0078) already add rules, imports and documents to a pact's pack when switched on. Lenses need the same merge, plus an organization default, a per-pact override with a reason, and a stamp on every valuation run.

## Decision
1. **A lens registry beside the pack registry** (`packages/domain/src/packs/lenses.ts`, `PACK_LENSES`). Each lens declares its id (`<pack>.<lens>`, e.g. `energy.abs`), version, company type, title, one-line *applies when*, and the help a first-time user needs: an `introduction` (what it checks), an `example` (one line, e.g. "Your exit is a securitization of the fields rather than a sale."), `evidenceAsked` and `whenOn`. Then its rule ids, the evidence types they read, its import targets and document categories. The pack's core rules are not lenses and stay always on; only the 2026-12 additions (and T-217) register.
2. **Offered only when it has something to run.** `available: false` keeps a lens out of every list until its rules ship, so nobody turns on a lens that checks nothing.
3. **The selection** (`resolveLensSelection`): for each lens offered to the pact's company type, the pact's own latest choice, else the organization's default for the company type, else the lens's platform default. Deterministic; configuration only, never a model decision.
4. **Off is silent, by construction.** `applyLenses(pack, companyType, enabled)` merges an enabled lens's rules, imports and document categories into the pack the pact reads, exactly as modules do. Everything already reads that pack: the rule run (findings), the import targets (imports), intake's checklist and categories (documents). A lens that is off is never merged, so its rules do not run and nothing asks for its evidence. Pactlab Rinse reads the core pack (`packFor`) and never asks for any lens's documents.
5. **Storage** (migration `20270220000000_pack_lenses`, expand only):
   - `organization_lens_defaults`: append-only, the latest per (organization, company type, lens) counts. Read by the organization's buy-side people (`app_is_org_member() AND app_is_buyer_analyst()`, as Criticals and comparables); written by owners and admins (the service checks the role). Audited `organization.lens_default_set` (allowed and denied).
   - `deal_lens_choices`: append-only, the latest per lens counts; origin `CREATION` (the starting selection made when the pact was created) or `OVERRIDE` (always with a reason, 3–1,000 characters, a CHECK). Who and when are the row; the lens's version is recorded. The pact's own side only (ADR 0080's once-per-statement form). Audited `deal.lenses_started` and `deal.lens_override_set`.
   - `valuation_runs.lens_selection` (JSONB): every run, scenario and persona-priced, stamps the exact selection it ran under (`{ lenses: [{ id, version, enabled, source }] }`). A different selection is a new run; earlier runs keep their stamp. Null on runs made before.
6. **A pact created without choosing** (an API client, a demo seed, a winner's linked pact) records nothing and follows the organization's current defaults. A pact created through the wizard records every offered lens's starting state, so a later change to the organization's default never changes an open deal's findings silently.
7. **Who may.** The deal lead and anyone who may write the pact override a lens (`BUYER_ANALYSIS_READ` and `DEAL_WRITE`). Counterparties (sellers on a buyer-led pact, bidders, investors) are answered 403 and never see a lens, a default or a choice; their own requests read no selection, so for them every lens is off.
8. **One copy of the help.** The registry's words are rendered unchanged by one component (`LensHelp`, `apps/web/app/(app)/deals/_lib/lens-help.tsx`) at pact creation (a *Lenses* step that appears only for a company type with lenses, pre-selected at the organization's defaults, with **Not sure — keep the defaults**), on the pact's Sources page (override with a reason) and in Settings → Your organization (defaults). A test renders all three and compares the help block.
9. **Valuation direction is untouched.** A lens's findings go through `VALUATION_DIRECTION_MAP` exactly like a core finding.

## Consequences
- **T-217 is not built yet.** `energy.abs` is registered with its help and `available: false`, no rules; T-217 adds its rules, evidence and imports to the registry entry and sets `available: true`, instead of a per-pact flag of its own. Until then no company type offers a lens, so no surface shows one on a real pact.
- **Help is English only.** The registry holds the words once; translating lens help is a follow-up (a catalog keyed by lens id, still one copy per language).
- A seller contributor's uploads never see a lens's import targets (they read no selection): lens evidence is imported by the buyer side.
- The site copy for lenses is T-261.
- **Rollback:** drop `valuation_runs.lens_selection`, `deal_lens_choices` and `organization_lens_defaults`; the code then reads no selection and every lens is off.

## Addendum (T-239, 2026-12-06): the first lens offered
`multifamily.assumable-debt` (ADR 0084) is the first available lens, so multifamily pacts now show the wizard's *Lenses* step. Its evidence, the shared real-estate loan terms, is offered on the pack through `importableTargets` and becomes an expected input only through the lens's own import targets.
