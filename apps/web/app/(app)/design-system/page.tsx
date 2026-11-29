import { PageHeader, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, StepPanel } from '@pactlab/ui';
import { Lightbulb } from 'lucide-react';
import { getI18n } from '../../../lib/i18n/server';

export default async function DesignSystemPage() {
  const c = (await getI18n()).m.designSystem;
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
      <EmptyState title={c.emptyTitle} description={c.emptyDescription} />
    </div>
  );
}
