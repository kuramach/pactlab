# Pactlab Model Scorecard — public benchmarks per routing job

**Date:** December 2, 2026 · **Status:** prior for T-132 routing decisions, refresh monthly
**Scope:** the seven T-132 job types — `deep_review`, `contract_scrub`, `extraction`, `classification`, `document_qa`, `vision`, `fast`

## Changes this month

Re-pull of December 2, 2026 against the November 21 edition. **No routing decision changed and no default chain changed.** The vision verdict is reworded only because its current route now has a score (below).

- **vision (§6):** BenchLM refreshed the multimodal & grounded board on Nov 27 (same method, BenchAlign v6.0; 120 ranked models, was 119). GPT-6.2 Astra 90.3 → 90.5 (#1, still *Estimated*), Claude Fable 5.2 87.1 → 87.2, Gemini 4 Carbon 85.8 → 85.9, **Claude Opus 5.5 80.6 → 81.5 (#6 → #5)**, Gemini 4 Argon 73.2 → 73.3 (#11 → #10), Kimi K3.1 Pro 70.2 → 70.0 (#18 → #19, still best open-weight). **New rows:** GPT-6.2 Sol 84.3 (#4), Gemini 4 Neon 80.5 (#6, *Estimated*). **▸ Gemini 3.1 Pro now has a figure: 62.1, #45 of 120** (last month: no public figure). It is the current route and it ranks well below every candidate under evaluation. The verdict stands: evaluate a successor, and keep Gemini 3.1 Pro until one passes the gate.
- **extraction (§3) and fast (§7):** legalbenchmarks.ai added six models to its November cycle (changelog Nov 22–25: GPT-6.2 Sol, GPT-6.2 Astra, GLM 5.3 FlashX Legal, Gemini 4 Carbon, Gemini 4 Neon, Gemini 4 Hydrogen). The method is the same and the earlier rows are unchanged. On Data Extraction: **Gemini 4 Neon 63.3% ($0.31)**, **Gemini 4 Hydrogen 62.1% ($0.23, 2m 11s)**, Gemini 4 Carbon 60.0% ($0.25), GPT-6.2 Astra 56.7% ($0.55). Opus 5.5 still leads at 76.7%. Hydrogen and Neon are added as models to evaluate for the cheap lane and the Gemini volume lane. Neither is promoted on the board alone.
- **deep_review (§1):** Harvey LAB-AA v1.1 now prints **cost per task** (Max variants: Astra for Law 6.2 $7.33, GPT-6.2 Astra $6.35, GPT-6.2 Sol $1.92, Claude Fable 5.2 $39.84, Claude Opus 5.5 $17.93), which replaces "no public figure". All-pass scores are unchanged. Opus 5.5 (Max) is #15 of 27 in the board's default view (was #14). Its hallucination rate is now read straight from AA (0.59 material/task, unchanged). **AA Intelligence Index moved to v5.0.2** (Terminal-Bench 4.1 replaces 4.0; FrontierCode-AA 2.0 regraded). That is a method change, so its scores are recorded fresh and are not compared with v5.0.1. Costs per index task are re-pulled this month.
- **document_qa (§5):** MKA Climb-WSR re-pulled from Artificial Analysis; all cited rows unchanged.
- **Unchanged on re-pull:** HLAB-Vals-1.1 (Updated 11/19), Vals Legal Research Bench (11/19), Vals LegalBench (10/13), and the legal-ai-model-router scorecard (no commit since 2026-11-20; still `data/scorecard-2026-11.md`, so there is no December file).
- **Not re-pulled (last figure kept, with its date):** MKA overall WSR (Google, Nov 10; AA publishes Climb-WSR only, and Google's source could not be reached). The fixed one-off studies (ContractScrub Aug 2026, A Few Good Clauses May 2026, Spellbook Labs 2026, MAUD/CUAD) are published once and have no new cycle.

## How to read this

**Public scores are priors, not verdicts.** They rank models for the Admin → AI models evaluation (ADR 0034) to test first and set the default order in the routing registry. They never admit a model to production by themselves: a model serves only after it passes Pactlab's own evaluation on Pactlab documents, inside the $3.50–$10.50 per-deal AI cost target.

**Score, per job** = (1) performance on the public benchmark that actually measures that job, in that benchmark's own metric — scores are **not** comparable across benchmarks or across a benchmark's own cycles when its method changed; (2) **cost per task** — the price of the finished answer, never the per-token list price (verbosity differs more than list price: in one measured run GPT-6 Astra billed 2× Claude Opus 5's token rate and cost ~half per answer, $0.26 vs $0.47 — legal-ai-model-router §8.1, 2026-09); (3) latency/speed where the board publishes it.

**Hard gates — pass/fail, never averaged into any score:**
- Provider data terms recorded in Admin → AI models: DPA in place **and** zero retention true
- US data residency for deal documents
- Pactlab evaluation passed (ADR 0034) on the exact model variant — board names are system names; variants (Max / High / base) score differently and are never merged
- API actually reachable from Pactlab's lanes (several board leaders below carry access caveats)

**Generation note:** the frontier moved since T-132 was designed. GPT-5.6/6.x, Gemini 4 and Claude Fable 5.x are the current boards' models; several models Pactlab currently routes to (marked **▸ current route**) no longer appear on the November boards at all — which is itself a finding, marked per job.

---

## 1. deep_review

**What measures it:** long-form expert review of deal documents. Closest public boards: Harvey **LAB-AA v1.1** (120 private legal tasks, hallucination-gated all-pass, AA-run), **HLAB-Vals-1.1** (agentic legal work with files), **MKA** (end-to-end professional tasks over dense files), and the **AA Intelligence Index** as a general-capability prior. Critical split: the legal boards punish *agentic, multi-file, long-horizon* work; Pactlab's deep_review is single-pass review with documents in context. The two harnesses rank the same models in opposite orders (legalbenchmarks.ai caveat 9).

**Harvey LAB-AA v1.1** — hallucination-gated all-pass %, re-pulled Dec 2, 2026 (Artificial Analysis; Max variants; cost per task as AA prints it):

| Model | All-pass | Cost/task | Note |
| --- | --- | --- | --- |
| Astra for Law 6.2 | 20.8% | $7.33 | Legal-configured **system** (model + proprietary case-law index), not a bare model; gated access |
| GPT-6.2 Astra | 15.0% | $6.35 | Best bare model on this board |
| Muse Wonder Full | 13.1% | no public figure | AA prints no cost |
| GPT-6.2 Sol | 11.1% | $1.92 | |
| Claude Fable 5.2 | 7.2% | $39.84 | |
| **▸ Claude Opus 5.5** | 4.2% (#15 of 27 in AA's default view; was #14) | $17.93 | Score unchanged. Best non-OpenAI hallucination rate: 0.59 material/task (AA, re-pulled Dec 2) |

**HLAB-Vals-1.1** — task pass %, board updated Nov 19, 2026 (Vals, 120-task holdout; re-pulled Dec 2, rows unchanged):

| Model | Task pass | Cost/test |
| --- | --- | --- |
| Gemini 4 Argon | 27.1% | $10.55 |
| GPT-6.2 Astra | 16.3% | $7.33 |
| Claude Sonnet 5.5 | 10.4% (#28) | $17.71 |
| **▸ Claude Opus 5.5** | 9.2% (#29) | $21.81 |

**Single-pass counterweight** — on legalbenchmarks.ai's single-pass boards (Nov 2026), Opus 5.5 is #1 in both drafting (48.4% task pass, $1.47/task) and extraction (76.7%, §3 below). **MKA** (Google DeepMind; AA's implementation, re-pulled Dec 2, 2026, unchanged; multi-file professional deliverables): Fable 5.2 56.6% Climb-WSR / 73.3% overall; Gemini 4 Neon (Xhigh) 56.5% / no public figure; Gemini 4 Carbon 54.3% / 71.9%, on ~5.7× fewer tokens (overall WSR: Google, Nov 10, not re-pulled). **AA Intelligence Index v5.0.2** (general prior; re-pulled Dec 2, 2026; **new method version**, so not comparable with last month's v5.0.1 figures): Fable 5.2 (Max) 64.8 ($26.54/index task), GPT-6.2 Astra (Max) 62.2 ($4.00), Gemini 4 Neon (Xhigh) 61.5 ($6.44), Opus 5.5 (Max) 59.1 ($10.04).

**Routing read:** primary **Claude Opus 5.5 ▸ current route** — correct for Pactlab's single-pass harness, where it leads every board. Fallback **GPT-6.2 Astra** (best bare model on the agentic boards). If deep_review ever becomes multi-file agentic work, this read inverts — re-weight to HLAB, where Gemini 4 Argon leads and Claude 5.5 models rank 28–40 at the board's highest costs.

## 2. contract_scrub

**What measures it:** exactly one public study isolates planted-error detection in contracts — **ContractScrub** (Aug 2026). No November board re-measures it on current models; treat successor performance as unmeasured.

| Model | Planted errors caught | Cost/task |
| --- | --- | --- |
| **▸ GPT-5.5** | **75%** | no public figure |
| **▸ Gemini 3.1 Pro** | 74% | no public figure |
| Claude Sonnet 4.6 | 69% | no public figure |
| Claude Opus 4.7 | 62% | no public figure |

Context for the acceptance bar (Spellbook Labs, SEC-filed contracts): ~60% of contracts contain ≥1 drafting issue; purchase/M&A agreements run a ~12–15% high-risk issue rate vs a 3.1% baseline — scrub stakes on deal paper start high, and catching 6 of 7 error classes is materially incomplete, not "86% good."

**Routing read:** primary **GPT-5.5 ▸ current route**, fallback **Gemini 3.1 Pro ▸ current route** — the study supports the current order, by 1 point. This is the one job where the routed models' own generation is the measured generation. Re-run the scrub eval (ADR 0034) on any successor before promoting it; no public score exists for GPT-5.6/6.x or Claude 5.5 on this job.

## 3. extraction

**What measures it:** legalbenchmarks.ai **Data Extraction** (documents in native form, every lawyer-written criterion met in both of two attempts) and **A Few Good Clauses** (26-field contract extraction, May 2026).

**legalbenchmarks.ai, November 2026 cycle** — re-pulled Dec 2, 2026 (rows added Nov 22–25 marked **new**; earlier rows unchanged):

| Model | Task pass | Criteria pass | Cost/task | Latency |
| --- | --- | --- | --- | --- |
| **Claude Opus 5.5** | **76.7%** | 91.1% | $2.71 | 3m 03s |
| Claude Fable 5.2 | 66.7% | 89.2% | $5.90 | 3m 07s |
| Claude Fable 5.1 | 63.3% | 89.9% | $1.15 | 3m 51s |
| Gemini 4 Neon (**new**) | 63.3% | 81.0% | $0.31 | 3m 51s |
| Gemini 4 Hydrogen (**new**) | 62.1% | 91.7% | $0.23 | 2m 11s |
| Gemini 4 Carbon (**new**) | 60.0% | 69.2% | $0.25 | 7m 13s |
| GPT-6.2 Astra (**new**) | 56.7% | 87.7% | $0.55 | 2m 19s |
| GPT-6 Astra | 56.7% | 88.4% | $0.93 | 2m 55s |
| Claude Haiku 5.5 | 56.7% | 82.3% | $0.20 | 1m 41s |
| Gemini 4 Argon | 53.3% | 86.2% | $0.27 | ~4m 33s |
| GPT-5.6 Sol | 46.7% | 82.0% | $0.20 | 2m 51s |
| Claude Sonnet 5.5 | 40.0% | 83.3% | $0.92 | 1m 54s |
| **▸ Gemini 3.1 Pro** | not on board | — | — | — |

**July 2026 cycle** (different metric — "reliability"; the source states the cycles are **not comparable**): GPT-5.6 Sol 89.7% (~$0.19/task), Claude Opus 4.8 86.2%, Claude Fable 5 86.2%, **▸ GPT-5.5** 82.8% ($0.15), **▸ Gemini 3.1 Pro** 65.5% ($0.07).

**A Few Good Clauses** (May 2026): **▸ Gemini 3.1 Pro** and Claude Opus 4.6 tied at 82% field accuracy; cost per contract $0.19 (Gemini) vs $1.38 (**▸ GPT-5.5**).

**Routing read:** the current primary's evidence is real but dated — Gemini 3.1 Pro tied for best in May and was cheapest in July, and it has no current-cycle score. On the November board Opus 5.5 still leads by 10 points but costs $2.71/task, which breaks the per-deal cost target if extraction runs per document at volume. Suggested shape: **split the job** — schema-bound field extraction is commoditised (a first-party run found strict JSON extraction at 11/11 fields on every frontier model tested), so route it on cost (Haiku 5.5 / Gemini Flash class, Opus fallback on low confidence); open-ended obligations extraction goes to **Opus 5.5** primary, Gemini lane as cost fallback. **▸ Gemini 3.1 Pro** stays the volume lane, not the quality lane. **New this month:** the current Gemini generation is now on the board, above Haiku 5.5 at a similar cost. Gemini 4 Hydrogen scores 62.1% (91.7% criteria) at $0.23, and Gemini 4 Neon 63.3% at $0.31. Evaluate both as successors for the volume lane and as challengers for the cheap schema-field lane. Haiku 5.5 is still the fastest (1m 41s vs 2m 11s). The eval decides, not the board.

## 4. classification

**What measures it:** the canonical datasets are **CUAD** (clause identification, 510 contracts) and **MAUD** (M&A deal-point comprehension, 92 question types) — and **no maintained public board scores current frontier models on either**. MAUD's public leaderboard carries only the 2023 paper's fine-tuned encoders (DeBERTa best; Conditions-to-Closing AUPR 48.2%, BigBird 46.6%, BERT 41.7%); CUAD's published results are 2021-era. The nearest current board, Vals **LegalBench** (legal-reasoning MCQ, updated Oct 13, 2026), is saturated — top ten within ~1.6 points: Fable 5 88.56%, **▸ Gemini 3.1 Pro** Preview 87.40%, GPT-5.6 Sol 86.97% at #10 — no routing signal on quality.

| Model | Public classification score (current frontier) |
| --- | --- |
| All current frontier models | **no public figure** on CUAD/MAUD |

**Routing read:** **▸ Gemini 3.1 Pro** stays — not on evidence of superiority, but because classification is structured-output work, and structured output is commoditised at the frontier (see §3). Route this job on cost and latency: a Flash-tier model is the expected end state, with the ADR 0034 eval as the only real arbiter. Do not spend Opus-class money here.

## 5. document_qa

**What measures it:** cited Q&A over a pact's document set. Closest boards: **MKA** (questions and deliverables over multiple visually dense files, incl. contracts) and the document/chart component of **BenchLM's multimodal blend** (§6). No public board isolates cited document Q&A with Pactlab's citation contract.

**MKA** (Google DeepMind; Climb-WSR re-pulled Dec 2, 2026 from Artificial Analysis, rows unchanged; overall WSR from Google, Nov 10, not re-pulled) — weighted satisfaction rate:

| Model | Climb-WSR (hard criteria) | Overall WSR | Note |
| --- | --- | --- | --- |
| Claude Fable 5.2 | 56.6% | 73.3% | |
| Gemini 4 Neon (Xhigh) | 56.5% | no public figure | Released Nov 18; High variant 54.6%, a separate row |
| Gemini 4 Carbon | 54.3% | 71.9% | ~5.7× fewer tokens than Fable 5.2 |
| Claude Opus 5.5 | 53.0% | no public figure | |
| Gemini 4 Argon | 51.3% | no public figure | |
| **▸ Gemini 3.1 Pro** | not evaluated | — | — |

Supporting signal: Gemini 4 Argon leads HLAB-Vals-1.1 (§1), the file-work board — the Gemini line is consistently strong on document-heavy work; even the best MKA score leaves the hard criteria under 57%, so citation-checking stays mandatory.

**Routing read:** direction of the current route is right, the generation is stale. **▸ Gemini 3.1 Pro** has no score on any current document board. Evaluate **Gemini 4 Argon** as successor primary (generally available; Carbon's access is limited — verify before routing), and add **Gemini 4 Neon (Xhigh)**, which ties the MKA leader within 0.1 point (access not yet verified; evaluate the Xhigh variant specifically). Fallback **Claude Opus 5.5** for single-pass Q&A over retrieved context.

## 6. vision

**What measures it:** **BenchLM multimodal & grounded** — a blend of image understanding, document/chart reading and visually grounded reasoning. Understanding only; says nothing about image generation. OCR-heavy work should also be tested for resolution and page-count behaviour, which the blend covers only partially.

**BenchLM multimodal & grounded (BenchAlign v6.0)** — data refreshed Nov 27, 2026 (re-pulled Dec 2):

| Model | Score | Note |
| --- | --- | --- |
| GPT-6.2 Astra | 90.5 | #1 of 120 (last month 90.3, #1 of 119); BenchLM label *Estimated* (thin independent evidence) |
| Claude Fable 5.2 | 87.2 | #2 (last month 87.1) |
| Gemini 4 Carbon | 85.9 | #3 (last month 85.8). Access limited — verify before routing |
| GPT-6.2 Sol | 84.3 | #4; **row added** |
| **Claude Opus 5.5** | 81.5 | **#5** (last month 80.6, #6) |
| Gemini 4 Neon | 80.5 | #6; **row added**; *Estimated* label |
| Gemini 4 Argon | 73.3 | #10 (last month 73.2, #11) |
| Kimi K3.1 Pro | 70.0 | Best open-weight (#19; last month 70.2, #18) |
| **▸ Gemini 3.1 Pro** | **62.1** | **#45 of 120. First figure on this board** (last month: no public figure) |

**Routing read:** **▸ Gemini 3.1 Pro** was picked for T-121 on its native document-vision path, and no current public board contradicts the *family* choice — but the routed model itself now scores 62.1 (#45), well below every candidate below, and the leaders sit in other generations. Evaluate **Gemini 4 Argon/Carbon** (family continuity, document strength in §5), **Claude Fable 5.2** (#2, the best-evidenced score at the top) and **GPT-6.2 Astra** (new #1, but on an *Estimated* label — the eval, not the board, decides) in the vision eval; keep Gemini 3.1 Pro until a successor passes the gate. Nemotron/Qwen VL remain eval challengers, not routing picks.

## 7. fast (triage / first-pass)

**What measures it:** no triage-specific board exists. The usable evidence is the cost/latency columns of the legal boards plus the July cheap tier — for triage, cost per task and latency *are* the score, with a quality floor from §3's task-pass column.

| Model | Quality floor (extraction task pass) | Cost/task | Latency | Source |
| --- | --- | --- | --- | --- |
| **Claude Haiku 5.5** | 56.7% (ties GPT-6 Astra) | $0.20 | **1m 41s — fastest on board** | legalbenchmarks.ai, Nov 2026 |
| Gemini 4 Hydrogen (**new**) | 62.1% | $0.23 | 2m 11s | legalbenchmarks.ai, Nov 2026 (added Nov 25) |
| GPT-6.1 Sol | 53.3% | $0.13 | 2m 22s | legalbenchmarks.ai, Nov 2026 |
| Gemini 3.5 Flash | 65.5% (July reliability) | ~$0.08 | no public figure | legalbenchmarks.ai, Jul 2026 |
| GPT-5.4-mini | 58.6% (July reliability) | ~$0.01 | no public figure | legalbenchmarks.ai, Jul 2026 |

**Routing read:** current default (Haiku/Flash class) is confirmed and can be sharpened: **Claude Haiku 5.5** primary — it ties flagship models on the extraction floor at $0.20/task with the best measured latency, and beats Sonnet 5.5 on both drafting and extraction boards at a quarter of the price. Fallback: Gemini Flash class. **New this month:** Gemini 4 Hydrogen is the first current-cycle Gemini row in this price tier, at 62.1% for $0.23 and 2m 11s. Evaluate it as the Gemini fallback in place of Gemini 3.5 Flash, whose only figure is from July and is not comparable. Haiku 5.5 stays primary: it is cheaper and faster, and quality above the floor is wasted spend here. Route on cost and speed only.

---

## Closing: scores vs Pactlab's current routing defaults

| Job | Current default | Verdict from public scores |
| --- | --- | --- |
| deep_review | Claude Opus 5.5 | **Supported.** Leads every single-pass legal board; its poor agentic-board ranks (LAB-AA/HLAB) describe a harness Pactlab doesn't run. No change. Add GPT-6.2 Astra as named fallback. |
| contract_scrub | GPT-5.5 | **Supported** by the only direct study (75% vs Gemini 74%). No change. Successors unmeasured — eval before any promotion. |
| extraction | Gemini 3.1 Pro | **Challenged.** No current-cycle score; Opus 5.5 leads Nov by 10 pts but at $2.71/task vs the per-deal cost ceiling. Split the job: cheap tier for schema fields, Opus 5.5 for open-ended extraction; Gemini stays the volume lane. New Nov-cycle rows: Gemini 4 Hydrogen (62.1%, $0.23) and Gemini 4 Neon (63.3%, $0.31). Evaluate both for the volume and cheap lanes. |
| classification | Gemini 3.1 Pro | **No public evidence either way** — the canonical boards carry no current frontier models. Keep; expect to route down to Flash tier on cost once the ADR 0034 eval confirms parity. |
| document_qa | Gemini 3.1 Pro | **Right family, stale generation.** Gemini 4 tops the document-heavy boards; evaluate Gemini 4 Argon as successor primary (and Gemini 4 Neon (Xhigh), new on MKA at 56.5%), Opus 5.5 fallback. |
| vision | Gemini 3.1 Pro | **Scored low on the current board:** 62.1, #45 of 120 (BenchLM, Nov 27). Leaders: GPT-6.2 Astra (90.5, Estimated), Fable 5.2 (87.2), Gemini 4 Carbon (85.9). Evaluate all three; no change until one passes the gate. |
| fast | Haiku/Flash class | **Confirmed, sharpen it:** name Haiku 5.5 the primary — flagship-tier quality floor, $0.20/task, fastest measured latency. Evaluate Gemini 4 Hydrogen (62.1%, $0.23) as the Gemini fallback. |

**Three cautions that outrank every table above:**
1. **Boards disagree by harness.** Single-pass boards and agentic boards rank the same models in opposite orders. Weight the board that matches Pactlab's actual harness per job — and re-check if a job's harness changes.
2. **Newest ≠ best is measured, not folklore:** Fable 5.2 trails Fable 5.1 on drafting at 2× cost; Opus 5 beats Opus 5.5 on legal research at under a third of the cost; Haiku 5.5 beats Sonnet 5.5 on drafting and extraction. Promote on the row, never the version number.
3. **Access is part of the score.** Astra for Law is a gated product, Gemini 4 Carbon's access is limited, Muse Spark's API access is unconfirmed — a leader Pactlab cannot call under its data terms is not a routing pick, whatever it scores.

**Sources (re-pulled Dec 2, 2026; previous edition Nov 21):** legalbenchmarks.ai Nov 2026 cycle (legalbenchmarks.ai/leaderboard/models, re-pulled Dec 2; rows added Nov 22–25 per legalbenchmarks.ai/methodology changelog) and the legal-ai-model-router canonical scorecard (github.com/sboghossian/legal-ai-model-router, `data/scorecard-2026-11.md`, no commit since 2026-11-20; no `scorecard-2026-12.md` yet) and its Jul 2026 cycle; ContractScrub (Aug 2026) and A Few Good Clauses (May 2026) per the Nov 17 frontier-models research; Artificial Analysis Intelligence Index v5.0.2 (scores and cost per index task re-pulled from artificialanalysis.ai/leaderboards/models Dec 2); Harvey LAB-AA v1.1 (artificialanalysis.ai/evaluations/harvey-lab-aa, scores, costs and hallucination rates re-pulled Dec 2, 2026) and Harvey's own holdout baselines (May 26, 2026); HLAB-Vals-1.1 and Vals Legal Research Bench (updated Nov 19, 2026, re-pulled Dec 2); BenchLM multimodal & grounded (refreshed Nov 27, 2026, benchlm.ai/multimodal-grounded, re-pulled Dec 2); MKA (Google DeepMind, Nov 10, 2026; Climb-WSR via Artificial Analysis, re-pulled Dec 2); MAUD/CUAD/LegalBench via the Atticus Project and Vals (Oct 13, 2026, re-pulled Dec 2); Spellbook Labs contract error study (2026).
