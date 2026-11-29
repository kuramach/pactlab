import { DEAL_ROLES } from '@pactlab/domain';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from '@pactlab/ui';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet, dealsApi } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { can, dealViewer } from '../../_lib/viewer';
import { cookies } from 'next/headers';
import { CopyButton } from '../../../_lib/copy-button';
import { addMember, inviteByEmail, revokeInvitation } from './actions';
import { UNSENT_INVITE_COOKIE } from './unsent-invite';

interface InvitationView {
  id: string;
  email: string;
  side: 'BUYER' | 'SELLER' | 'ADVISOR';
  role: string;
  status: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  invitedByName: string | null;
  expiresAt: string;
  emailStatus: 'SENT' | 'FAILED' | null;
  emailProblem: 'SUPPRESSED' | 'UNAVAILABLE' | null;
}

// Per-user data: never prerender.
export const dynamic = 'force-dynamic';

/** Who works on this deal, with which role — and adding colleagues. */
export default async function TeamPage({
  params,
  searchParams,
}: {
  params: Promise<{ dealId: string }>;
  searchParams: Promise<{ outcome?: string; person?: string }>;
}) {
  const t = await getI18n();
  const c = t.m.team;
  const roleText = c.roles;
  const sideOfRole: Partial<Record<string, string>> = { TARGET_CONTRIBUTOR: c.sides.SELLER, ADVISER: c.sides.ADVISOR };
  const { dealId } = await params;
  const { outcome, person } = await searchParams;
  // The colleague picker searches the organization when it has more people than fit (T-126).
  const personQuery = typeof person === 'string' ? person.trim().slice(0, 120) : '';
  const unsent = outcome === 'invite-not-emailed' ? parseUnsent((await cookies()).get(UNSENT_INVITE_COOKIE)?.value) : null;
  const [viewer, organization, invitations] = await Promise.all([
    dealViewer(dealId),
    dealsApi.organizationMembers({ limit: 100, ...(personQuery ? { q: personQuery } : {}) }),
    apiGet<{ items: InvitationView[] }>(`/v1/deals/${dealId}/invitations`),
  ]);
  const manager = can.manageMembers(viewer.role);
  const candidates = organization.kind === 'ok' ? organization.data.items : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold tracking-tight">{c.title}</h2>
        <p className="text-sm text-muted-foreground">{c.intro}</p>
      </div>
      {unsent ? (
        // T-125: the invitation exists, but its email did not go out. Say why, and hand over the link.
        <div role="alert" className="flex flex-col gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p>
            {t.fill(c.unsent.lead, { email: unsent.email, problem: c.emailProblem[unsent.problem] })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-white px-2 py-1 text-xs">{unsent.link}</code>
            <CopyButton text={unsent.link} label={c.unsent.copy} />
          </div>
        </div>
      ) : null}
      <OutcomeBanner
        outcome={outcome}
        messages={c.outcomes}
        t={t}
      />
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardContent className="divide-y divide-border p-0">
            {viewer.members.map((member) => {
              const role = roleText[member.role as keyof typeof roleText];
              return (
                <div key={member.id} className="flex items-start justify-between gap-3 px-5 py-4 text-sm">
                  <div className="flex flex-col">
                    <span className="font-medium">
                      {member.displayName}
                      {member.userId === viewer.userId ? <span className="text-muted-foreground"> {c.you}</span> : null}
                    </span>
                    <span className="text-muted-foreground">{role?.detail}</span>
                  </div>
                  <span className="flex flex-col items-end gap-1">
                    <Badge variant={member.role === 'DEAL_LEAD' ? 'reviewed' : 'neutral'}>{role?.label ?? member.role}</Badge>
                    {sideOfRole[member.role] ? <Badge variant="evidence">{sideOfRole[member.role]}</Badge> : null}
                    {member.status !== 'ACTIVE' ? <Badge variant="danger">{member.status.toLowerCase()}</Badge> : null}
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-6">
        {manager ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{c.invite.title}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              <form action={inviteByEmail.bind(null, dealId)} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 font-medium">
                  {c.invite.email}
                  <input name="email" type="email" required className="rounded-md border border-border bg-background px-3 py-2" />
                </label>
                <label className="flex flex-col gap-1 font-medium">
                  {c.invite.sideAndRole}
                  <select name="sideRole" defaultValue="SELLER:TARGET_CONTRIBUTOR" className="rounded-md border border-border bg-background px-3 py-2">
                    <optgroup label={c.sides.SELLER}>
                      <option value="SELLER:TARGET_CONTRIBUTOR">{c.invite.sellerContributor}</option>
                    </optgroup>
                    <optgroup label={c.sides.ADVISOR}>
                      <option value="ADVISOR:ADVISER">{c.invite.advisorEvidence}</option>
                      <option value="ADVISOR:VIEWER">{c.invite.advisorAnalysis}</option>
                    </optgroup>
                    <optgroup label={c.sides.BUYER}>
                      <option value="BUYER:ANALYST">{c.invite.analyst}</option>
                      <option value="BUYER:REVIEWER">{c.invite.reviewer}</option>
                      <option value="BUYER:VIEWER">{c.invite.viewer}</option>
                    </optgroup>
                  </select>
                </label>
                <p className="text-xs text-muted-foreground">
                  {c.invite.note}
                </p>
                <div>
                  <Button type="submit" size="sm">
                    {c.invite.send}
                  </Button>
                </div>
              </form>
              {invitations.kind === 'ok' && invitations.data.items.length > 0 ? (
                <ul className="mt-4 flex flex-col divide-y divide-border border-t border-border" aria-label={c.invite.invitations}>
                  {invitations.data.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        {item.email} <span className="text-muted-foreground">· {c.sides[item.side]}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Badge variant={item.status === 'ACCEPTED' ? 'reviewed' : item.status === 'PENDING' ? 'draft' : 'neutral'}>{item.status.toLowerCase()}</Badge>
                        {item.status === 'PENDING' && item.emailStatus === 'FAILED' ? (
                          <span className="text-xs text-amber-900" title={item.emailProblem ? c.emailProblem[item.emailProblem] : undefined}>
                            {c.invite.notDelivered}
                          </span>
                        ) : null}
                        {item.status === 'PENDING' ? (
                          <form action={revokeInvitation.bind(null, dealId, item.id)}>
                            <Button variant="link" size="sm" type="submit">
                              {c.invite.withdraw}
                            </Button>
                          </form>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.add.title}</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {manager && organization.kind === 'ok' && (organization.data.total > candidates.length || personQuery) ? (
              <form method="get" role="search" className="mb-3 flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 font-medium">
                  {c.add.find}
                  <input name="person" defaultValue={personQuery} maxLength={120} placeholder={c.add.placeholder} className="rounded-md border border-border bg-background px-3 py-2" />
                </label>
                <Button type="submit" variant="outline" size="sm">
                  {c.add.search}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {personQuery ? t.fill(c.add.matching, { total: organization.data.total }) : t.fill(c.add.showing, { count: candidates.length, total: organization.data.total })}
                </span>
              </form>
            ) : null}
            {manager ? (
              <form action={addMember.bind(null, dealId)} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1 font-medium">
                  {c.add.person}
                  <select name="userId" required className="rounded-md border border-border bg-background px-3 py-2">
                    {candidates.map((person) => (
                      <option key={person.userId} value={person.userId}>
                        {person.displayName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 font-medium">
                  {c.add.role}
                  <select name="role" defaultValue="ANALYST" className="rounded-md border border-border bg-background px-3 py-2">
                    {DEAL_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {roleText[role].label}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-xs text-muted-foreground">{c.add.note}</p>
                <div>
                  <Button type="submit" size="sm">
                    {c.add.save}
                  </Button>
                </div>
              </form>
            ) : (
              <p className="text-muted-foreground">{c.add.leadOnly}</p>
            )}
          </CardContent>
        </Card>
        </div>
      </div>
    </div>
  );
}

function parseUnsent(value: string | undefined): { email: string; link: string; problem: 'SUPPRESSED' | 'UNAVAILABLE' } | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as { email?: unknown; link?: unknown; problem?: unknown };
    if (typeof parsed.email !== 'string' || typeof parsed.link !== 'string' || !/^https?:\/\/[^\s]+\/invite\/[A-Za-z0-9_-]{43}$/.test(parsed.link)) return null;
    return { email: parsed.email, link: parsed.link, problem: parsed.problem === 'SUPPRESSED' ? 'SUPPRESSED' : 'UNAVAILABLE' };
  } catch {
    return null;
  }
}
