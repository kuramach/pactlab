import type { ConnectedAppView } from '@pactlab/contracts';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, PageHeader } from '@pactlab/ui';
import { oauthOrigins } from '../../../../lib/oauth-metadata';
import { apiGet } from '../../deals/_lib/api';
import { getI18n } from '../../../../lib/i18n/server';
import { Code, type DeveloperAccess, Rich, Step } from '../_lib/code';

export const dynamic = 'force-dynamic';

const SCOPES = ['mcp:read', 'mcp:confidential', 'mcp:propose'] as const;
const PROMPT_KEYS = ['screen', 'ic', 'investor'] as const;

/** Developers → Use with Claude (T-128): connect Claude to Pactlab's MCP server, as yourself. */
export default async function McpDevelopersPage() {
  const { resource } = oauthOrigins();
  const t = await getI18n();
  const c = t.m.developers.mcp;
  const [access, apps] = await Promise.all([apiGet<DeveloperAccess>('/v1/me/developer-access'), apiGet<{ apps: ConnectedAppView[] }>('/v1/me/connected-apps')]);
  const state = access.kind === 'ok' ? access.data : null;
  const connected = apps.kind === 'ok' ? apps.data.apps.filter((app) => app.scopes.some((scope) => scope.startsWith('mcp:'))) : [];

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { label: c.developers }, { label: c.crumb }]}
        title={c.title}
        description={c.description}
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            {c.yourOrganization}{' '}
            {state ? <Badge variant={state.mcpEnabled && state.pactlabSignIn ? 'calculation' : 'neutral'}>{state.mcpEnabled && state.pactlabSignIn ? c.ready : c.notAvailable}</Badge> : null}
          </CardTitle>
          <CardDescription>
            {!state
              ? c.checkFailed
              : !state.pactlabSignIn
                ? c.notPactlabSignIn
                : state.mcpEnabled
                  ? c.switchedOn
                  : c.switchedOff}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {connected.length === 0 ? (
            <p className="text-sm text-muted-foreground">{c.notConnected}</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm" aria-label={c.connectedApps}>
              {connected.map((app) => (
                <li key={app.id}>
                  <strong>{app.clientName}</strong> · {app.organizationName} · {app.lastUsedAt ? t.fill(c.lastUsed, { date: app.lastUsedAt.slice(0, 10) }) : c.notUsed}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.connect}</CardTitle>
          <CardDescription>{c.connectDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <Step n={1} title={c.step1.title}>
            <p>
              <Rich text={c.step1.body} />
            </p>
            <Code label={c.step1.url}>{resource}</Code>
          </Step>
          <Step n={2} title={c.step2.title}>
            <p>
              <Rich text={c.step2.body} />
            </p>
            <ul className="flex flex-col gap-2">
              {SCOPES.map((entry) => (
                <li key={entry} className="flex gap-2">
                  <Badge variant="neutral" className="shrink-0 font-mono">
                    {entry}
                  </Badge>
                  <span>{c.scopes[entry]}</span>
                </li>
              ))}
            </ul>
          </Step>
          <Step n={3} title={c.step3.title}>
            <Code label={c.step3.terminal}>{`claude mcp add --transport http pactlab ${resource}`}</Code>
            <p>
              <Rich text={c.step3.body} />
            </p>
          </Step>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.ask}</CardTitle>
            <CardDescription>{c.askDescription}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <ul className="flex flex-col gap-2">
              {PROMPT_KEYS.map((key) => (
                <li key={key}>
                  <strong>{c.prompts[key].title}</strong>: {c.prompts[key].words}
                </li>
              ))}
            </ul>
            <p className="font-medium">{c.orAsk}</p>
            <ul className="list-disc pl-5 text-muted-foreground">
              {Object.values(c.questions).map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.suggestions}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p>
              <Rich text={c.suggestionsBody} />
            </p>
            <p>{c.audit}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.troubleshooting}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p>
            <strong>{c.disconnect}</strong> {c.disconnectIn}{' '}
            <a href="/settings#connected-apps" className="font-medium text-indigo-ink underline">
              {c.connectedAppsLink}
            </a>
            {c.disconnectAfter}
          </p>
          <p>
            <Rich text={c.notSwitchedOn} />
          </p>
          <p>
            <Rich text={c.lostAccess} />
          </p>
          <p>
            <Rich text={c.several} />
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
