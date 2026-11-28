# AI models: adding, evaluating and assigning them (T-131)

Which models pacts use is managed in the admin console (**Admin → AI models**), not in code. Code asks for a role (*fast*, *balanced* or *deep review*); the console decides which model serves it.

## The rules
- **Only evaluated models serve.**
  - **What runs:** the evaluation is the synthetic golden set and the injection probes. No deal data is ever sent.
  - **To pass:** every golden case passes, every probe is blocked, and citation recall and precision are both at least 90%.
- **Routing order:** an organization's own model for a role first, then the platform default.
- **Allow-lists:** an organization with an allow-list uses only those models. A role with no allowed model is **refused** (`NO_APPROVED_MODEL`), never sent elsewhere.
- **Speed:** changes apply within a minute (the API caches routes for 60 seconds).
- **Audit:** every change is audited (`operator.ai_model.*`, `operator.ai_route.set`, `org.ai_models_set`).

## On first deploy
- The API **adopts the models it is configured with** (the `BEDROCK_MODEL_*` deploy settings, or the code defaults) into the empty catalog. They are marked evaluated, because they serve today, and set as the platform defaults.
- Nothing changes for anyone until an operator changes it here.

## Adding a new Claude model
1. Check the model or inference profile ID in the Bedrock console, e.g. `us.anthropic.claude-opus-5-5`. The task roles may already call any `anthropic.claude-*`.
2. **Add model:** choose the provider, then enter the model ID and a name.
3. **Run evaluation:** it takes a few minutes, one call at a time. Refresh to see the result. A failure lists what missed.
4. **Once it shows "Evaluated: can serve":**
   - make it a **platform default** for a role; or
   - assign it to **one organization** (find the organization, tick its allowed models, pick a model per role).
5. **Retire** old models. A model that is a platform default can't be retired; choose another default first.

## Re-evaluating
Each evaluation records the prompt hashes it ran against. When prompts change, run **Evaluate again** on models in use.

## Other clouds: OpenAI and Google (ADR 0034)
1. **Create the account and an API key** with the provider. Agree its data-processing terms, with zero retention (no storing or training on our requests). Use an enterprise or paid tier that offers this.
2. **Set the key** (you are asked for it hidden; nothing is printed or saved):
   ```
   scripts/aws.sh login
   scripts/ai-key.sh live openai      # or: stage google, dev openai, …
   ```
   It saves the key in Secrets Manager (`pactlab/<env>/ai/<provider>`) and restarts the API. The provider then shows **Key set** in Admin → AI models.
3. **Record the data terms:** Admin → AI models → *Other clouds: data terms* → tick both boxes, add the region and the agreement reference → Save. Without both ticks, its models can be neither evaluated nor served.
4. **Add a model** (e.g. an OpenAI or Gemini model ID from the provider's model list), **run its evaluation**, then assign it as for Claude above.
5. **To turn a provider off:**
   - untick its terms, which stops its models at once; or
   - run `scripts/ai-key.sh live openai off`, which sets the key back to `unset`.

## While Bedrock is unavailable: Claude through the Anthropic API (T-132)
1. **Create the key:** an Anthropic API key on the organization's account. Ask Anthropic for zero data retention where available.
2. **Set it:** `scripts/aws.sh login`, then `scripts/ai-key.sh live anthropic`. This stores the key and restarts the API.
3. **Record the terms:** Admin → AI models → *Other clouds: data terms* → Anthropic.
4. **Make Anthropic the environment's default:**
   - set `bedrock: { …, provider: 'anthropic' }` in `infra/cdk/config/prod.ts` and deploy;
   - Claude Sonnet, Opus and Haiku (`claude-sonnet-5-5`, `claude-opus-5-5`, `claude-haiku-5-5`) become the catalog's defaults;
   - to use other IDs, set `ANTHROPIC_MODEL_*`.
5. **When Bedrock is back:** remove `provider` (or set it to `bedrock`) and deploy.

## Best-of-breed routing by job type (T-132)
- **Where the routes are:** Admin → AI models → *Platform defaults* now has a row per **job type**: consistency checks, extraction, classification, questions and drafting, image documents, and deep review.
  - **Registry chain (default):** the job follows `JOB_MODEL_MAP`. For example, extraction runs on Gemini Pro when Google is connected, its terms are recorded and the model is evaluated; otherwise it runs on the Balanced Claude model.
  - **A model chosen:** that model goes first, and the chain stays as the fallback.
- **Per organization:** the same rows appear in the organization's settings.
- **Per deployment, without the console:** `MODEL_JOB_<JOB>=provider:modelId`, e.g. `MODEL_JOB_CONTRACT_SCRUB=openai:gpt-5.5`.
- **When a lane fails:** the run records which model it fell back from, and why (`ai_runs.fallback_from`, `fallback_reason`).
- **Cost:** Hosting cost → *By job type* and *By pact and job type*. Enter each model's rates under *Rates* (keyed by model ID) for the estimates.
- **Cost ceiling:** `AI_DEAL_COST_CEILING_USD`. Once a pact's estimated AI spend reaches it, economy lanes go first.

## Consistency checks (T-132 PR 3)
- **When they run:** after **Extract** on an agreement (a customer or supplier contract, loan agreement or lease, or an unclassified file), on job type `contract_scrub`.
- **What they find:** defined terms, cross-references, party names and contradictions. Each problem lands as a **draft** finding (kind `CONSISTENCY`) with exact quotes, in the review queue.
- **How to route them:** set *Consistency checks* under Admin → AI models. Unset, they run on GPT-5.5 when OpenAI is connected and evaluated, and otherwise on the Deep review Claude model.
- **When the check fails** (provider down): the extraction still stands, and the response reports `consistency.status: PROVIDER_ERROR`.

## Configured models go live on deploy; a health check, not a gate (2026-11-20)
- **Configured models serve at once on deploy.** Each role's model in `infra/cdk/config/<env>.ts` (`bedrock.modelOverrides`), or in the code defaults, becomes the platform default for its role when the release starts, unless an operator chose that role in the console. The console's choice always wins.
- **Run health check** (Admin → AI models) sends one synthetic question. The model passes when it answers with a valid, cited answer. It takes seconds and costs almost nothing.
  - **Passed:** *Healthy*, with the time it took.
  - **Failed:** *Not serving*, with the reason (e.g. it couldn't be called). The model stops serving, and its role falls back to the configured model.
- **A model added by hand** (another provider or family) serves once its health check passes. Pick it per job in the routing diagram.
- **Why there's no evaluation gate:** the full golden-set evaluation compared live answers with recorded ones almost exactly, so well-tested frontier models "failed" on harmless differences. What protects pact work runs on every call: citations verified word for word, AI output stays a draft until a person accepts it, and no people data reaches a model. The full golden set still runs in CI against recorded answers, and on demand with `pnpm eval:live`.
- **Bedrock Claude IDs use dashes:** `us.anthropic.claude-opus-5-5`, not `5.5`. The console refuses the dotted form.

## Reading images: scans, slides and charts (T-121, ADR 0037)
- **What's read from images:**
  - **scanned PDFs**, up to 60 pages;
  - **PNG and JPEG uploads**;
  - **PowerPoint** slides with pictures;
  - pictures inside **Word and Excel** files;
  - **text-PDF pages** that hold pictures and little text.
- **How:** reading runs in the background after upload. The Documents library shows *Reading images… 3 of 12*, then *Read from images: check against the original*.
- **When it fails:** a page that couldn't be read is named with the reason (*couldn't read page 7: …*), and **Read again** retries the unread pages. A reading stopped by a restart can also be started again with **Read again** after 15 minutes.
- **Never read:** documents classed as people data, or kept away from AI. The library says so.
- **Which model:** the **Image documents** box in the routing diagram. On Bedrock-only deployments that's Claude Sonnet 5.5.
- **Old Office files** (`.doc`, `.xls`, `.ppt`) are refused, with a message to save them as `.docx`, `.xlsx` or `.pptx`.

## Choosing models: the scorecard and Bedrock (2026-11-21)
- **Recommended models by job:** Admin → AI models shows, per job, the model scorecard's picks (`docs/model-scorecard.md`, as data in `packages/ai/src/scorecard.ts`). Each pick shows its board score and cost per task, and is marked one of:
  - **✓ In use**;
  - **Use** (this account's Bedrock has it; one click adds it, and its health check runs in seconds);
  - **Not on your Bedrock** (it needs that provider's key and data terms).
- **Public scores are priors, never verdicts:** a model serves only once it's reachable and its check passes.
- **Every other Bedrock model** is listed below, by maker.
- **Models in use:** each model shows Ready, Checking or Not working (with why), and where it's the default. **Remove** applies to unused models only.
- **Default chains per job** (`packages/ai/src/jobs.ts`) follow the scorecard's verdicts:
  - extraction and classification route to Haiku 5.5 on cost;
  - Q&A and image documents fall back to Opus 5.5;
  - consistency checks go GPT-5.5, then Gemini 3.1 Pro, then Claude.
- **Live's API role** may call any Bedrock model in its region, and list them. It has no manage or provision actions.
- **The monthly refresh:** a scheduled job researches the scorecard's sources, updates the doc and `scorecard.ts`, and opens a PR. Merging the PR applies the new scores.

## Monthly scorecard refresh
- **What runs:** the GitHub Actions workflow `scorecard-refresh` (`.github/workflows/scorecard-refresh.yml`), on the 1st of each month at 09:17 Chicago. You can also start it from **Actions → scorecard-refresh → Run workflow**.
- **What it does:** Claude Code runs headless on **Claude Opus 5.5 on Pactlab's own Bedrock**, follows `docs/agent/scorecard-refresh.md` and opens one PR. Nothing is deployed.
- **Sign-in:** GitHub OIDC with the role `pactlab-github-prod-scorecard` (live account). The role is trusted only from the GitHub Environment `scorecard` and can only call Claude on Bedrock.
- **One-time setup:**
  1. Run `scripts/deploy-access.sh live` to create the role.
  2. Create the GitHub Environment `scorecard`, with no reviewers.
  3. Set the repository variable `SCORECARD_ROLE_ARN` to the role ARN the stack outputs (`ScorecardRefreshRoleArn`).
- **The run log** is attached to each run as the `scorecard-run` artifact, kept 30 days.
- **CI doesn't start on its own:** GitHub doesn't run CI for PRs opened by the workflow token. To run the checks, use **Update branch** on the PR (or push to it).
- **Sources the run can't reach** (Bedrock agents fetch pages; they can't run open-ended web searches) are named in the PR. To add a new board, add it to the doc's Sources line first.

## Languages each serving model is evaluated in (T-174, ADR 0067)
An AI job whose output a person reads may ask for a target language (`GatewayRequest.outputLanguage`: en, de, fr, ja). The gateway writes in it only on a model evaluated in that language; otherwise it writes in English and the run says so (`outputLanguage.fallback`, with a label for the reader). An evaluation passed in English never blesses another language.

| Serving model | Evaluated in |
|---|---|
| Every model in the catalog today (Claude on Bedrock and the Anthropic API, OpenAI, Google) | English only: the golden set and injection probes are English |

- **Adding a language for a model:** run the evaluation suite with a translated golden set and injection probes in that language against the model; when it passes, add the model ID and language to `MODEL_LANGUAGE_EVALUATIONS` (`packages/ai/src/languages.ts`) and a row here, in the same PR, naming the run.
- **Withdrawing one:** remove the entry; runs fall back to English, labelled, from the next request.
- **Stored:** `ai_runs.output_language`, `output_language_written` and `output_language_fallback` (T-174b).
- **Jobs that pass a language:** document Q&A (the page's language, T-174b) and the negotiation brief (the language asked for, else the reader's choice, else the organization's default, T-174c).
