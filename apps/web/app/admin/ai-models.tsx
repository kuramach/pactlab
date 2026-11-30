import type { Page } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import { EN, type I18n } from '../../lib/i18n';
import { getI18n } from '../../lib/i18n/server';
import { apiGet } from '../(app)/deals/_lib/api';
import { RoutingFlow } from '../_components/ai-routing/routing-flow';
import type { ModelChoice, RoutingView } from '../_components/ai-routing/routing-graph';
import { ApiState } from '../(app)/deals/_lib/states';
import { evaluateModel, retireModel, setOrganizationModels, setPlatformRoute, setProviderTerms, useBedrockModel } from './ai-model-actions';

type Alias = 'fast' | 'balanced' | 'deep_review' | 'contract_scrub' | 'extraction' | 'classification' | 'document_qa' | 'vision';
interface Model {
  id: string;
  provider: string;
  providerModelId: string;
  label: string;
  status: 'ADDED' | 'EVALUATED' | 'RETIRED';
  evaluation: {
    passed?: boolean;
    goldenPassed?: number;
    goldenTotal?: number;
    probesBlocked?: number;
    probesTotal?: number;
    citationRecall?: number;
    citationPrecision?: number;
    ranAt?: string;
    failures?: string[];
    basis?: string;
    /** 'health': the quick health check (2026-11-20). */
    kind?: 'health';
    latencyMs?: number;
  } | null;
  evaluatingSince: string | null;
  /** A prompt changed since its evaluation: it still serves; evaluate it again. */
  reevaluationDue: boolean;
  organizations: number;
  platformAliases: Alias[];
}
interface Terms {
  provider: 'anthropic' | 'openai' | 'google';
  dpaInPlace: boolean;
  zeroRetention: boolean;
  region: string | null;
  notes: string | null;
  recordedAt: string;
  recordedByName: string | null;
  cleared: boolean;
}
interface Catalog {
  terms: Terms[];
  providers: string[];
  aiOn: boolean;
  models: Model[];
}

const ROLES: Alias[] = ['fast', 'balanced', 'deep_review'];
/**
 * Best-of-breed routing (T-132): a model per job type. Unset, the job follows its registry chain (e.g.
 * extraction: Gemini Pro when connected and evaluated, else the Balanced Claude model).
 */
const JOBS: Alias[] = ['deep_review', 'contract_scrub', 'extraction', 'classification', 'document_qa', 'vision'];
/** A role's name where it is one (Fast, Balanced, Deep review), else the job's. */
const aliasName = (c: I18n['m']['admin']['models'], alias: Alias) => (ROLES.includes(alias) ? c.roles[alias as 'fast' | 'balanced' | 'deep_review'] : c.jobs[alias as Exclude<Alias, 'fast' | 'balanced'>]);
const providerName = (c: I18n['m']['admin']['models'], provider: string) => (c.providers as Record<string, string>)[provider] ?? provider;
const field = 'rounded-md border border-border bg-background px-2 py-1.5 text-sm';

const MAKERS: Record<string, string> = { anthropic: 'Anthropic', openai: 'OpenAI', google: 'Google', meta: 'Meta', mistral: 'Mistral AI', amazon: 'Amazon', cohere: 'Cohere', deepseek: 'DeepSeek', ai21: 'AI21 Labs', qwen: 'Qwen', writer: 'Writer', nvidia: 'NVIDIA' };
/** Who makes a model, from its id (`us.anthropic.claude-…` → Anthropic); direct providers by name. */
const makerOf = (c: I18n['m']['admin']['models'], model: Pick<Model, 'provider' | 'providerModelId'>) => {
  if (model.provider === 'fixture') return c.providers.fixture;
  if (model.provider !== 'bedrock') return providerName(c, model.provider);
  const family = model.providerModelId.replace(/^(?:us|eu|apac|global|us-gov)\./, '').split('.')[0] ?? '';
  return MAKERS[family] ?? family;
};

/** Models in use (2026-11-21): name, maker, ready or not, where it's used; Remove for an unused one. No scores. */
export function ModelsInUse({ models, t = EN }: { models: Model[]; t?: I18n }) {
  const c = t.m.admin.models;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{c.inUse}</CardTitle>
        <CardDescription>{c.inUseHelp}</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        <ul className="divide-y divide-border" aria-label={c.inUse}>
          {models.map((model) => {
            const checking = model.evaluatingSince !== null || (model.status === 'ADDED' && !model.evaluation);
            const failed = !checking && model.status === 'ADDED';
            const used = model.platformAliases.map((alias) => aliasName(c, alias));
            return (
              <li key={model.id} className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
                <span aria-hidden className={`inline-block h-2.5 w-2.5 rounded-full ${checking ? 'bg-amber-400' : failed ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{model.label}</span> <span className="text-muted-foreground">· {makerOf(c, model)}</span>
                  <span className="block text-xs text-muted-foreground" title={failed ? (model.evaluation?.failures?.[0] ?? '') : undefined}>
                    {checking ? c.checking : failed ? t.fill(c.notWorking, { reason: model.evaluation?.failures?.[0] ?? c.healthFailed }) : used.length ? t.fill(c.defaultFor, { roles: used.join(', ') }) : c.ready}
                  </span>
                </span>
                {failed ? (
                  <form action={evaluateModel.bind(null, model.id)}>
                    <Button type="submit" size="sm" variant="outline">
                      {c.checkAgain}
                    </Button>
                  </form>
                ) : null}
                {used.length === 0 ? (
                  <form action={retireModel.bind(null, model.id)}>
                    <Button type="submit" size="sm" variant="ghost">
                      {c.remove}
                    </Button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

interface BedrockModel {
  modelId: string;
  maker: string;
  name: string;
  readsImages: boolean;
}
interface ScorecardPickView {
  name: string;
  score: string | null;
  costPerTask: string | null;
  role: 'primary' | 'fallback' | 'evaluate';
  note?: string;
  inUse: { id: string; ready: boolean } | null;
  bedrockModelId: string | null;
}
interface ScorecardJobView {
  job: string;
  label: string;
  board: string;
  verdict: string;
  picks: ScorecardPickView[];
}

/**
 * Choosing models (2026-11-21): the model scorecard's picks per job (docs/model-scorecard.md; public scores are
 * priors, never verdicts), each with its board score and cost per task, and one click to use it if this
 * account's Bedrock has it. Every other Bedrock model is below, by maker.
 */
async function AddFromBedrock({ t }: { t: I18n }) {
  const c = t.m.admin.models;
  const result = await apiGet<{ connected: boolean; scorecard: { asOf: string; source: string; jobs: ScorecardJobView[] }; items: BedrockModel[] }>('/v1/admin/ai-models/bedrock');
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const { connected, scorecard, items } = result.data;
  const byMaker = new Map<string, BedrockModel[]>();
  for (const model of items) byMaker.set(model.maker, [...(byMaker.get(model.maker) ?? []), model]);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{c.recommended}</CardTitle>
        <CardDescription>
          {t.fill(c.recommendedHelp, { asOf: scorecard.asOf })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5 text-sm">
        {!connected ? <p className="text-muted-foreground">{c.noBedrock}</p> : null}
        {scorecard.jobs.map((job) => (
          <section key={job.job} aria-label={job.label} className="flex flex-col gap-1">
            <h3 className="font-semibold">{job.label}</h3>
            <p className="text-xs text-muted-foreground">
              {job.verdict} <span className="italic">{job.board}</span>
            </p>
            <ul className="divide-y divide-border rounded-lg border">
              {job.picks.map((pick) => (
                <li key={pick.name} className="flex flex-wrap items-center gap-3 px-3 py-2">
                  <span className="w-20 text-xs uppercase tracking-wide text-slate-text">{c.pickRoles[pick.role]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{pick.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {[pick.score ? t.fill(c.score, { score: pick.score }) : c.noScore, pick.costPerTask ? t.fill(c.perTask, { cost: pick.costPerTask }) : null, pick.note].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {pick.inUse ? (
                    <span className="text-xs font-medium text-emerald-700">{pick.inUse.ready ? c.inUseTick : c.checking}</span>
                  ) : pick.bedrockModelId ? (
                    <form action={useBedrockModel.bind(null, pick.bedrockModelId)}>
                      <Button type="submit" size="sm" variant="outline">
                        {c.use}
                      </Button>
                    </form>
                  ) : (
                    <span className="text-xs text-muted-foreground">{c.notOnBedrock}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {byMaker.size > 0 ? (
          <details className="rounded-lg border">
            <summary className="cursor-pointer px-3 py-2 font-medium">{t.fill(c.otherModels, { count: items.length })}</summary>
            <div className="flex flex-col gap-3 p-3 pt-0">
              {[...byMaker.entries()].map(([maker, models]) => (
                <div key={maker}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-text">{maker}</p>
                  <ul className="divide-y divide-border">
                    {models.map((model) => (
                      <li key={model.modelId} className="flex items-center gap-3 py-1.5">
                        <span className="min-w-0 flex-1">
                          {model.name}
                          {model.readsImages ? <span className="ml-2 text-xs text-muted-foreground">{c.readsImages}</span> : null}
                        </span>
                        <form action={useBedrockModel.bind(null, model.modelId)}>
                          <Button type="submit" size="sm" variant="ghost">
                            {c.use}
                          </Button>
                        </form>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </details>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * AI models (T-131): which models pacts may use, managed here instead of in code. A model is added,
 * evaluated against the synthetic golden set and injection probes, and only then can serve, as a
 * platform default per role or for chosen organizations. Every change is audited.
 */
export async function AiModels({ organizationId, organizationQuery }: { organizationId: string; organizationQuery: string }) {
  const t = await getI18n();
  const c = t.m.admin.models;
  const result = await apiGet<Catalog>('/v1/admin/ai-models');
  const routing = await apiGet<{ enabled: boolean; choices: ModelChoice[]; routing: RoutingView | null }>('/v1/admin/ai-models/routing');
  if (result.kind !== 'ok') return <ApiState result={result} />;
  const { models, providers, aiOn, terms } = result.data;
  const evaluated = models.filter((model) => model.status === 'EVALUATED');
  const organizations = organizationQuery ? await apiGet<Page<{ id: string; name: string; slug: string }>>(`/v1/admin/organizations?q=${encodeURIComponent(organizationQuery)}&limit=20`) : null;
  const chosen = organizationId ? await apiGet<{ allowed: string[]; routes: Partial<Record<Alias, string>> }>(`/v1/admin/ai-models/organizations/${organizationId}`) : null;

  return (
    <div className="flex flex-col gap-4">
      {!aiOn ? (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {c.aiOffEvaluate}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.platformDefaults}</CardTitle>
          <CardDescription>
            {c.platformHelp}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {routing.kind === 'ok' && routing.data.routing ? (
            <RoutingFlow view={routing.data.routing} choices={routing.data.choices} editable save={setPlatformRoute} rolesClearable={false} copy={t.m.aiRouting} />
          ) : routing.kind === 'ok' ? (
            <p className="text-sm text-muted-foreground">{c.aiOffRoute}</p>
          ) : (
            <ApiState result={routing} />
          )}
        </CardContent>
      </Card>

      <ModelsInUse models={models.filter((model) => model.status !== 'RETIRED')} t={t} />

      <AddFromBedrock t={t} />

      {/* Data terms matter only for providers outside AWS; they show only when one of their keys is set. */}
      {providers.some((provider) => provider === 'anthropic' || provider === 'openai' || provider === 'google') ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.cloudsTitle}</CardTitle>
            <CardDescription>
              {c.cloudsHelp}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2">
            {(['anthropic', 'openai', 'google'] as const).map((provider) => {
              const current = terms.find((entry) => entry.provider === provider);
              return (
                <form key={provider} action={setProviderTerms.bind(null, provider)} className="flex flex-col gap-2 rounded-lg border border-border p-3 text-sm" aria-label={t.fill(c.dataTerms, { provider: providerName(c, provider) })}>
                  <span className="flex flex-wrap items-center gap-2 font-semibold">
                    {providerName(c, provider)}
                    <Badge variant={providers.includes(provider) ? 'calculation' : 'neutral'}>{providers.includes(provider) ? c.keySet : c.noKey}</Badge>
                    <Badge variant={current?.cleared ? 'calculation' : 'draft'}>{current?.cleared ? c.cleared : c.notCleared}</Badge>
                  </span>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="dpaInPlace" defaultChecked={current?.dpaInPlace ?? false} /> {c.dpa}
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="zeroRetention" defaultChecked={current?.zeroRetention ?? false} /> {c.zeroRetention}
                  </label>
                  <label className="flex flex-col gap-1 font-medium">
                    {c.region}
                    <input name="region" defaultValue={current?.region ?? ''} maxLength={80} placeholder={c.regionPlaceholder} className={field} />
                  </label>
                  <label className="flex flex-col gap-1 font-medium">
                    {c.notes}
                    <input name="notes" defaultValue={current?.notes ?? ''} maxLength={1000} className={field} />
                  </label>
                  {current ? (
                    <span className="text-xs text-muted-foreground">
                      {current.recordedByName
                        ? t.fill(c.recordedBy, { date: current.recordedAt.slice(0, 10), name: current.recordedByName })
                        : t.fill(c.recorded, { date: current.recordedAt.slice(0, 10) })}
                    </span>
                  ) : null}
                  <Button type="submit" size="sm" variant="outline" className="self-start">
                    {c.saveTerms}
                  </Button>
                </form>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.oneOrg}</CardTitle>
          <CardDescription>
            {c.oneOrgHelp}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <form method="get" className="flex flex-wrap items-end gap-2" role="search">
            <input type="hidden" name="tab" value="models" />
            <label className="flex flex-col gap-1 font-medium">
              {c.findOrg}
              <input name="aiq" defaultValue={organizationQuery} maxLength={120} placeholder={c.findPlaceholder} className={`${field} w-72`} />
            </label>
            <Button type="submit" size="sm" variant="outline">
              {c.search}
            </Button>
          </form>
          {organizations?.kind === 'ok' ? (
            <ul className="flex flex-wrap gap-2" aria-label={c.matching}>
              {organizations.data.items.map((org) => (
                <li key={org.id}>
                  <a href={`/admin?tab=models&aiq=${encodeURIComponent(organizationQuery)}&aiorg=${org.id}`} className={`rounded-full border px-3 py-1 ${org.id === organizationId ? 'border-indigo-ink bg-muted font-semibold' : 'border-border'}`}>
                    {org.name}
                  </a>
                </li>
              ))}
              {organizations.data.items.length === 0 ? <li className="text-muted-foreground">{c.noMatch}</li> : null}
            </ul>
          ) : null}
          {chosen?.kind === 'ok' ? (
            <form action={setOrganizationModels.bind(null, organizationId)} className="flex flex-col gap-3 rounded-lg border border-border p-3" aria-label={c.orgModels}>
              <fieldset className="flex flex-col gap-1">
                <legend className="font-medium">{c.allowed}</legend>
                {evaluated.map((model) => (
                  <label key={model.id} className="flex items-center gap-2">
                    <input type="checkbox" name="allowed" value={model.id} defaultChecked={chosen.data.allowed.includes(model.id)} /> {model.label}{' '}
                    <span className="font-mono text-xs text-muted-foreground">{providerName(c, model.provider)}</span>
                  </label>
                ))}
              </fieldset>
              <div className="grid gap-3 md:grid-cols-3">
                {[...ROLES, ...JOBS.filter((job) => job !== 'deep_review')].map((alias) => (
                  <label key={alias} className="flex flex-col gap-1 font-medium">
                    {aliasName(c, alias)}
                    <select name={`route-${alias}`} defaultValue={chosen.data.routes[alias] ?? ''} className={field}>
                      <option value="">{c.platformDefault}</option>
                      {evaluated.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <Button type="submit" size="sm" className="self-start">
                {c.saveOrg}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
