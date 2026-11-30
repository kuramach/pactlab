import type { CleanTeamView } from '@pactlab/contracts';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@pactlab/ui';
import type { I18n } from '../../../../../../lib/i18n';
import { approveCleanTeamMember, endCleanTeamMember, nameCleanTeamMember } from './actions';

const STATUS_VARIANT = { AWAITING_SELLER: 'draft', AWAITING_BUYER: 'draft', ACTIVE: 'reviewed', ENDED: 'neutral' } as const;

/**
 * The clean team (T-200h, ADR 0078 §4): the seller's party and the buyer's deal lead name and approve members;
 * a member reads clean-team releases only once both approved. The API decides who may do what.
 */
export function CleanTeamCard({ dealId, team, t }: { dealId: string; team: CleanTeamView; t: I18n }) {
  const c = t.m.verifiedSources.cleanTeam;
  return (
    <Card id="clean-team">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.help}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
        {team.member ? <p className="rounded-md border border-border bg-muted/40 px-3 py-2">{c.you}</p> : null}
        {team.members.length === 0 ? (
          <p className="text-muted-foreground">{c.empty}</p>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border">
            {team.members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="font-medium">{member.name}</span>
                <Badge variant={STATUS_VARIANT[member.status]}>{c.status[member.status]}</Badge>
                <span className="text-muted-foreground">{c.namedBy[member.namedSide]}</span>
                <span className="ml-auto flex gap-2">
                  {member.canApprove ? (
                    <form action={approveCleanTeamMember.bind(null, dealId, member.id)}>
                      <Button type="submit" size="sm">
                        {c.approve}
                      </Button>
                    </form>
                  ) : null}
                  {member.canEnd ? (
                    <form action={endCleanTeamMember.bind(null, dealId, member.id)}>
                      <Button type="submit" variant="ghost" size="sm">
                        {c.end}
                      </Button>
                    </form>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
        {team.canName ? (
          team.candidates.length === 0 ? (
            <p className="text-muted-foreground">{c.noCandidates}</p>
          ) : (
            <form action={nameCleanTeamMember.bind(null, dealId)} className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1 text-xs font-medium">
                {c.nameLabel}
                <select name="userId" required className="rounded-md border border-border px-2 py-1 text-sm">
                  {team.candidates.map((candidate) => (
                    <option key={candidate.userId} value={candidate.userId}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" variant="outline" size="sm">
                {c.name}
              </Button>
            </form>
          )
        ) : null}
      </CardContent>
    </Card>
  );
}
