import type { Page } from '@pactlab/contracts';
import { Badge, Button, Card, EmptyState, PageHeader } from '@pactlab/ui';
import { Bell } from 'lucide-react';
import Link from 'next/link';
import { keepParams, Pager, pagerLinks, pageApiQuery, readPage } from '../../_components/pager';
import { apiGet } from '../deals/_lib/api';
import { ApiState } from '../deals/_lib/states';
import { markAllNotificationsRead, markNotificationRead, openNotification } from './actions';
import { getI18n } from '../../../lib/i18n/server';

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

interface NotificationItem {
  id: string;
  urgency: 'ACT_NOW' | 'FYI';
  title: string;
  dealName: string;
  link: string;
  createdAt: string;
  readAt: string | null;
  emailStatus: string;
}

/**
 * The inbox behind the bell (T-145): what changed on your pacts, newest first. Each item opens the
 * exact place in the pact; only what you may already see there is listed.
 */
export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const t = await getI18n();
  const c = t.m.notificationsInbox;
  const when = (iso: string) => `${t.dateTime(iso)} UTC`;
  const emailNotes = c.emailNotes as Record<string, string>;
  const unreadOnly = params['unread'] === 'true';
  const position = readPage(params);
  const query = new URLSearchParams(pageApiQuery(position));
  if (unreadOnly) query.set('unread', 'true');
  const result = await apiGet<Page<NotificationItem>>(`/v1/notifications?${query}`);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        tone="navy"
        breadcrumbs={[{ href: '/', label: c.home }, { label: c.title }]}
        title={c.title}
        description={c.description}
        actions={
          <form action={markAllNotificationsRead}>
            <Button type="submit" variant="outline" size="sm">
              {c.markAllRead}
            </Button>
          </form>
        }
      />
      <nav aria-label={c.show} className="flex gap-4 text-sm">
        <Link href="/notifications" aria-current={unreadOnly ? undefined : 'page'} className={unreadOnly ? 'hover:underline' : 'font-semibold'}>
          {c.all}
        </Link>
        <Link href="/notifications?unread=true" aria-current={unreadOnly ? 'page' : undefined} className={unreadOnly ? 'font-semibold' : 'hover:underline'}>
          {c.unread}
        </Link>
        <Link href="/settings/notifications" className="ml-auto text-indigo-ink hover:underline">
          {c.settings}
        </Link>
      </nav>
      {result.kind !== 'ok' ? (
        <ApiState result={result} />
      ) : result.data.items.length === 0 ? (
        <EmptyState icon={<Bell aria-hidden className="h-6 w-6" />} title={unreadOnly ? c.nothingUnread : c.nothingYet} description={c.emptyDescription} />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-border" aria-label={c.title}>
            {result.data.items.map((item) => (
              <li key={item.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm ${item.readAt ? '' : 'bg-muted/40'}`}>
                <div className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    {item.readAt ? null : <span className="sr-only">{c.unreadPrefix}</span>}
                    <span className={item.readAt ? '' : 'font-semibold'}>{item.title}</span>
                    {item.urgency === 'ACT_NOW' ? <Badge>{c.actNow}</Badge> : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {item.dealName} · {when(item.createdAt)}
                    {emailNotes[item.emailStatus] ? ` · ${emailNotes[item.emailStatus]}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {item.readAt ? null : (
                    <form action={markNotificationRead.bind(null, item.id)}>
                      <Button type="submit" variant="ghost" size="sm" aria-label={t.fill(c.markReadLabel, { title: item.title, pact: item.dealName })}>
                        {c.markRead}
                      </Button>
                    </form>
                  )}
                  <form action={openNotification.bind(null, item.id, item.link)}>
                    <Button type="submit" size="sm" aria-label={t.fill(c.openLabel, { title: item.title, pact: item.dealName })}>
                      {c.open}
                    </Button>
                  </form>
                </div>
              </li>
            ))}
          </ul>
          <Pager label={c.pages} base="/notifications" links={pagerLinks({ ...result.data, itemCount: result.data.items.length }, position, keepParams(params))} />
        </Card>
      )}
    </div>
  );
}
