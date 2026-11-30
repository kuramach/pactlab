import { PageHeader, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, PROVIDER_BRANDS, ProviderButton, StepPanel, type ProviderAction, type ProviderId } from '@pactlab/ui';
import { Lightbulb } from 'lucide-react';
import { getI18n } from '../../../lib/i18n/server';

/** One of each look: the providers' own buttons, a brand-colour button and the neutral style (T-203). */
const PROVIDER_EXAMPLES: readonly (readonly [ProviderId, ProviderAction])[] = [
  ['slack', 'install'],
  ['teams', 'sign-in'],
  ['line', 'sign-in'],
  ['quickbooks', 'connect'],
  ['xero', 'connect'],
  ['github', 'connect'],
  ['telegram', 'connect'],
  ['jira', 'connect'],
  ['google-drive', 'sign-in'],
  ['netsuite', 'connect'],
];

export default async function DesignSystemPage() {
  const t = await getI18n();
  const c = t.m.designSystem;
  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <PageHeader
        breadcrumbs={[{ href: '/', label: c.home }, { href: '/settings', label: c.settings }, { label: c.title }]}
        title={c.title}
        description={c.description}
      />
      <Card>
        <CardHeader>
          <CardTitle>{c.buttons}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button>{c.primary}</Button>
          <Button variant="secondary">{c.secondary}</Button>
          <Button variant="outline">{c.outline}</Button>
          <Button variant="ghost">{c.ghost}</Button>
          <Button variant="destructive">{c.destructive}</Button>
          <Button disabled>{c.disabled}</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{c.provenance}</CardTitle>
          <CardDescription>{c.provenanceDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Badge variant="evidence">{c.sourceEvidence}</Badge>
          <Badge variant="calculation">{c.calculation}</Badge>
          <Badge variant="draft">{c.modelDraft}</Badge>
          <Badge variant="reviewed">{c.reviewed}</Badge>
          <Badge variant="danger">{c.blocked}</Badge>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{c.stepPanel}</CardTitle>
          <CardDescription>{c.stepPanelDescription}</CardDescription>
        </CardHeader>
        <CardContent>
          <StepPanel
            label={c.stepExample}
            icon={<Lightbulb />}
            eyebrow={c.stepEyebrow}
            title={c.stepTitle}
            actions={
              <>
                <Button type="button" size="sm" variant="outline">
                  {c.back}
                </Button>
                <Button type="button" size="sm">
                  {c.next}
                </Button>
              </>
            }
          >
            <p className="text-slate-text">{c.stepBody}</p>
          </StepPanel>
        </CardContent>
      </Card>
      <Card id="provider-buttons">
        <CardHeader>
          <CardTitle>{c.providerButtons}</CardTitle>
          <CardDescription>{c.providerButtonsDescription}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-3">
            {PROVIDER_EXAMPLES.map(([provider, action]) => (
              <ProviderButton key={`${provider}-${action}`} provider={provider} action={action} label={t.fill(c.providerConnect, { provider: PROVIDER_BRANDS[provider].name })} locale={t.locale} />
            ))}
          </div>
          <div className="flex flex-col gap-3 rounded-lg bg-navy p-4">
            <span className="text-sm text-white">{c.onDark}</span>
            <div className="flex flex-wrap gap-3">
              {PROVIDER_EXAMPLES.map(([provider, action]) => (
                <ProviderButton key={`${provider}-${action}`} theme="dark" provider={provider} action={action} label={t.fill(c.providerConnect, { provider: PROVIDER_BRANDS[provider].name })} locale={t.locale} />
              ))}
            </div>
          </div>
        </CardContent>
      </Card>
      <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
    </div>
  );
}
