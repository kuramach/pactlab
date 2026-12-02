import { Badge, Button, Card, CardContent, CardHeader, CardTitle, ConfirmButton, EmptyState } from '@pactlab/ui';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { BidFiles, CommentThreads, type BidFileView, type CommentView } from '../bid/threads';
import { addBidder, answerQuestion, bidAction, inviteBidder, nextRound, replyToComment, saveProcess } from './actions';
import { formatAmount } from '@pactlab/domain';

interface OfferView {
  id: string;
  version: number;
  round: number;
  price: string;
  currency: string;
  preMoney: string | null;
  structure: string;
  conditions: string | null;
  validUntil: string | null;
  submittedAt: string;
}

interface BoardView {
  canRun: boolean;
  venture: boolean;
  process: { status: 'OPEN' | 'AWARDED' | 'CLOSED'; round: number; offerDeadline: string | null; sharedSummary: string | null; dataRoomUrl: string | null; ndaText: string | null; awardedBidId: string | null };
  bids: {
    id: string;
    firmName: string;
    status: string;
    round: number;
    ndaAcceptedAt: string | null;
    passReason: string | null;
    people: string[];
    invited: string[];
    latestOffer: OfferView | null;
    offers: OfferView[];
    openQuestions: number;
    comments: CommentView[];
    files: BidFileView[];
  }[];
  questions: { id: string; firmName: string; question: string; askedAt: string; answer: string | null; scope: 'PRIVATE' | 'ALL' | null }[];
  published: { id: string; question: string; answer: string }[];
}

const STATUS_TONE: Record<string, 'neutral' | 'reviewed' | 'draft' | 'danger' | 'calculation'> = { INVITED: 'neutral', ACTIVE: 'calculation', OFFERED: 'reviewed', SHORTLISTED: 'reviewed', PASSED: 'neutral', DECLINED: 'neutral', WON: 'reviewed' };

const money = (offer: OfferView) => formatAmount(offer.price, offer.currency, { fraction: 'trim' });
const inputClass = 'w-full rounded-md border border-border bg-background px-2 py-1 text-sm';

/**
 * The seller's bid process (T-097): the shared view and NDA, the bidders
 * board, offers side by side, and the questions inbox. Pactlab compares
 * offers but never ranks them or recommends one — the seller decides.
 */
export default async function BiddersPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.bidders;
  const { dealId } = await params;
  const outcome = (await searchParams)['outcome'];
  const board = await apiGet<BoardView>(`/v1/deals/${dealId}/sale`);
  if (board.kind !== 'ok') {
    return board.kind === 'not-found' ? <EmptyState title={c.notSeller.title} description={c.notSeller.description} /> : <ApiState result={board} />;
  }
  const { process, bids, questions, published, canRun, venture } = board.data;
  const open = process.status === 'OPEN';
  const offers = bids.filter((bid) => bid.latestOffer);
  const shortlisted = bids.filter((bid) => bid.status === 'SHORTLISTED').length;
  const unanswered = questions.filter((question) => question.answer === null);

  return (
    <div className="flex max-w-7xl flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Badge variant={open ? 'calculation' : 'reviewed'}>{open ? t.fill(c.header.roundOpen, { round: process.round }) : process.status === 'AWARDED' ? c.header.awarded : c.header.closed}</Badge>
        {process.offerDeadline ? <span className="text-muted-foreground">{t.fill(c.header.due, { when: process.offerDeadline.slice(0, 16).replace('T', ' ') })}</span> : <span className="text-muted-foreground">{c.header.noDeadline}</span>}
        {canRun && open && shortlisted > 0 ? (
          <form action={nextRound.bind(null, dealId)}>
            <Button type="submit" size="sm" variant="outline">
              {t.fill(c.header.nextRound, { next: process.round + 1, count: shortlisted })}
            </Button>
          </form>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.board.title}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm">
          {bids.length === 0 ? <p className="text-muted-foreground">{c.board.none}</p> : null}
          <ul className="flex flex-col divide-y divide-border">
            {bids.map((bid) => (
              <li key={bid.id} className="flex flex-col gap-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">{bid.firmName}</span>
                  <span className="flex items-center gap-2">
                    {bid.openQuestions > 0 ? <span className="text-xs text-muted-foreground">{t.fill(c.board.openQuestions, { count: bid.openQuestions })}</span> : null}
                    <Badge variant={STATUS_TONE[bid.status] ?? 'neutral'}>{(c.statuses as Readonly<Record<string, string>>)[bid.status] ?? bid.status}</Badge>
                  </span>
                </div>
                <div className="text-xs text-muted-foreground">
                  {bid.people.length > 0 ? t.fill(c.board.people, { names: bid.people.join(', ') }) : c.board.nobody}
                  {bid.invited.length > 0 ? t.fill(c.board.invited, { names: bid.invited.join(', ') }) : ''}
                  {bid.ndaAcceptedAt ? t.fill(c.board.nda, { date: bid.ndaAcceptedAt.slice(0, 10) }) : ''}
                </div>
                {bid.latestOffer ? (
                  <div className="text-xs">
                    {t.fill(c.board.latest, { version: bid.latestOffer.version, round: bid.latestOffer.round })}<span className="font-semibold">{money(bid.latestOffer)}</span> — {bid.latestOffer.structure}
                  </div>
                ) : null}
                {bid.passReason ? <div className="text-xs text-muted-foreground">{t.fill(c.board.passed, { reason: bid.passReason })}</div> : null}
                {bid.files.length > 0 ? (
                  <div className="text-xs">
                    <span className="font-medium">{t.fill(c.board.filesFrom, { firm: bid.firmName })}</span>
                    <BidFiles dealId={dealId} files={bid.files} t={t} />
                  </div>
                ) : null}
                {bid.comments.length > 0 ? (
                  <details className="text-xs" open={bid.comments.some((comment) => (comment.replies ?? []).length === 0)}>
                    <summary className="cursor-pointer font-medium">
                      {t.fill(c.board.threads, { count: bid.comments.length, firm: bid.firmName })}
                    </summary>
                    <div className="mt-2">
                      <CommentThreads comments={bid.comments} reply={(comment) => replyToComment.bind(null, dealId, comment.id)} replyLabel={c.board.reply} t={t} />
                    </div>
                  </details>
                ) : null}
                {canRun && open && ['INVITED', 'ACTIVE', 'OFFERED', 'SHORTLISTED'].includes(bid.status) ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <form action={inviteBidder.bind(null, dealId, bid.id)} className="flex items-center gap-2">
                      <input name="email" type="email" required placeholder={c.board.emailPlaceholder} aria-label={t.fill(c.board.inviteAria, { firm: bid.firmName })} className="w-52 rounded-md border border-border bg-background px-2 py-1 text-xs" />
                      <Button type="submit" size="sm" variant="outline">
                        {c.board.invite}
                      </Button>
                    </form>
                    {bid.status === 'OFFERED' || bid.status === 'ACTIVE' ? (
                      <form action={bidAction.bind(null, dealId, bid.id, 'shortlist')}>
                        <Button type="submit" size="sm" variant="outline">
                          {c.board.shortlist}
                        </Button>
                      </form>
                    ) : null}
                    {bid.latestOffer ? (
                      <form action={bidAction.bind(null, dealId, bid.id, 'award')}>
                        <Button type="submit" size="sm">
                          {t.fill(c.board.award, { firm: bid.firmName })}
                        </Button>
                      </form>
                    ) : null}
                    {venture && bid.latestOffer?.preMoney ? (
                      <form action={bidAction.bind(null, dealId, bid.id, 'round-model')}>
                        <Button type="submit" size="sm" variant="outline">
                          {c.board.addToComparison}
                        </Button>
                      </form>
                    ) : null}
                    {/* Declining ends the firm's access at once: confirmed first (T-213b item 16). */}
                    <form action={bidAction.bind(null, dealId, bid.id, 'decline')}>
                      <ConfirmButton
                        label={c.board.decline}
                        prompt={t.fill(c.board.declineConfirm.prompt, { firm: bid.firmName })}
                        note={c.board.declineConfirm.note}
                        confirm={c.board.declineConfirm.confirm}
                        cancel={c.board.declineConfirm.cancel}
                      />
                    </form>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          {canRun && open ? (
            <form action={addBidder.bind(null, dealId)} className="flex flex-wrap items-center gap-2">
              <input name="firmName" required placeholder={c.board.firmPlaceholder} aria-label={c.board.firmAria} className="w-72 rounded-md border border-border bg-background px-2 py-1" />
              <Button type="submit" size="sm">
                {c.board.add}
              </Button>
            </form>
          ) : null}
        </CardContent>
      </Card>

      {offers.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.offers.title}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            <p className="text-xs text-muted-foreground">{c.offers.note}</p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] border-collapse text-left">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium" scope="col">
                      {c.offers.term}
                    </th>
                    {offers.map((bid) => (
                      <th key={bid.id} className="py-1 pr-3 font-medium" scope="col">
                        {bid.firmName}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      [c.offers.price, (offer: OfferView) => money(offer)],
                      ...(venture ? ([[c.offers.preMoney, (offer: OfferView) => (offer.preMoney ? formatAmount(offer.preMoney, offer.currency, { fraction: 'trim' }) : '—')]] as const) : []),
                      [c.offers.structure, (offer: OfferView) => offer.structure],
                      [c.offers.conditions, (offer: OfferView) => offer.conditions ?? '—'],
                      [c.offers.validUntil, (offer: OfferView) => offer.validUntil ?? '—'],
                      [c.offers.version, (offer: OfferView) => t.fill(c.offers.versionValue, { version: offer.version, round: offer.round, date: offer.submittedAt.slice(0, 10) })],
                    ] as const
                  ).map(([label, value]) => (
                    <tr key={label} className="border-t border-border align-top">
                      <th scope="row" className="py-2 pr-3 text-xs font-medium text-muted-foreground">
                        {label}
                      </th>
                      {offers.map((bid) => (
                        <td key={bid.id} className="py-2 pr-3">
                          {value(bid.latestOffer as OfferView)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{c.questions.title}{unanswered.length > 0 ? t.fill(c.questions.toAnswer, { count: unanswered.length }) : ''}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          {questions.length === 0 ? <p className="text-muted-foreground">{c.questions.none}</p> : null}
          {questions.map((question) => (
            <div key={question.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
              <div className="text-xs text-muted-foreground">
                {question.firmName} · {question.askedAt.slice(0, 10)}
              </div>
              <p>{question.question}</p>
              {question.answer ? (
                <p className="text-muted-foreground">
                  <span className="font-medium text-foreground">{question.scope === 'ALL' ? c.questions.answeredToAll : c.questions.answeredPrivately}:</span> {question.answer}
                </p>
              ) : canRun ? (
                <form action={answerQuestion.bind(null, dealId, question.id)} className="flex flex-col gap-2">
                  <textarea name="answer" required rows={2} aria-label={c.questions.answerAria} className={inputClass} />
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label className="flex items-center gap-1">
                      <input type="radio" name="scope" value="PRIVATE" defaultChecked /> {t.fill(c.questions.onlyFirm, { firm: question.firmName })}
                    </label>
                    <label className="flex items-center gap-1">
                      <input type="radio" name="scope" value="ALL" /> {c.questions.allBidders}
                    </label>
                    <Button type="submit" size="sm">
                      {c.questions.answer}
                    </Button>
                  </div>
                </form>
              ) : null}
            </div>
          ))}
          {published.length > 0 ? <p className="text-xs text-muted-foreground">{t.fill(c.questions.published, { count: published.length })}</p> : null}
        </CardContent>
      </Card>

      {canRun && open ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.process.title}</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={saveProcess.bind(null, dealId)} className="flex flex-col gap-3 text-sm">
              <label className="flex flex-col gap-1">
                {c.process.summary}
                <textarea name="sharedSummary" rows={4} defaultValue={process.sharedSummary ?? ''} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                {c.process.dataRoom}
                <input name="dataRoomUrl" type="url" placeholder={c.process.dataRoomPlaceholder} defaultValue={process.dataRoomUrl ?? ''} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                {c.process.nda}
                <textarea name="ndaText" rows={3} defaultValue={process.ndaText ?? ''} className={inputClass} />
              </label>
              <label className="flex flex-col gap-1">
                {c.process.deadline}
                <input name="offerDeadline" type="datetime-local" defaultValue={process.offerDeadline ? process.offerDeadline.slice(0, 16) : ''} className={`${inputClass} w-64`} />
              </label>
              <p className="text-xs text-muted-foreground">{c.process.documents}</p>
              <div>
                <Button type="submit" size="sm">
                  {c.process.save}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
