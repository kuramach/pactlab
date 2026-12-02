import { Badge, Button, Card, CardContent, CardHeader, CardTitle, ConfirmButton, FileDrop } from '@pactlab/ui';
import type { Page } from '@pactlab/contracts';
import Link from 'next/link';
import { keepParams, pageApiQuery, Pager, pagerLinks, readPage } from '../../../../_components/pager';
import { getI18n } from '../../../../../lib/i18n/server';
import { apiGet } from '../../_lib/api';
import { OutcomeBanner } from '../../_lib/outcome';
import { ApiState } from '../../_lib/states';
import { acceptNda, askQuestion, attachFile, commentOnDocument, passBid, startLinkedPact, submitOffer } from './actions';
import { BidFiles, CommentThreads, type BidFileView, type CommentView } from './threads';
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

interface MyBidView {
  pact: { organizationId: string; dealId: string; name: string; company: string; companyType: string | null; currency: string };
  handover: { sellerLeadName: string | null; sellerLeadEmail: string | null } | null;
  process: { status: 'OPEN' | 'AWARDED' | 'CLOSED'; round: number; offerDeadline: string | null; ndaText: string | null; sharedSummary: string | null; dataRoomUrl: string | null };
  bid: { id: string; firmName: string; status: string; round: number; ndaAccepted: boolean; passReason: string | null };
  offers: OfferView[];
  comments: CommentView[];
  files: BidFileView[];
  questions: { id: string; question: string; askedAt: string; answer: string | null; scope: 'PRIVATE' | 'ALL' | null }[];
  published: { id: string; question: string; answer: string; publishedAt: string }[];
}

const money = (currency: string, value: string) => formatAmount(value, currency, { fraction: 'trim' });
const inputClass = 'w-full rounded-md border border-border bg-background px-2 py-1 text-sm';

interface SharedDocument {
  id: string;
  fileName: string;
  pageCount: number;
}

/**
 * A bidder's own bid (T-097): the seller's NDA, then their shared view,
 * questions and answers, and the offer form. A bidder only ever sees their
 * own bid — never another bidder.
 */
export default async function BidPage({ params, searchParams }: { params: Promise<{ dealId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getI18n();
  const c = t.m.bid;
  const { dealId } = await params;
  const search = await searchParams;
  const outcome = search['outcome'];
  const docsAt = readPage(search, 'docs');
  const mine = await apiGet<MyBidView>(`/v1/deals/${dealId}/my-bid`);
  if (mine.kind !== 'ok') return <ApiState result={mine} />;
  const { pact, process, bid, offers, questions, published, comments, files } = mine.data;
  const ndaPending = Boolean(process.ndaText) && !bid.ndaAccepted;
  const live = process.status === 'OPEN' && ['INVITED', 'ACTIVE', 'OFFERED', 'SHORTLISTED'].includes(bid.status);
  // The shared data room, a page at a time (T-126).
  const documents = ndaPending ? null : await apiGet<Page<SharedDocument>>(`/v1/deals/${dealId}/documents?${pageApiQuery(docsAt)}`);
  const latest = offers[offers.length - 1];

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <OutcomeBanner outcome={typeof outcome === 'string' ? outcome : undefined} messages={c.outcomes} t={t} />

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-medium">{bid.firmName}</span>
        <Badge variant={bid.status === 'WON' ? 'reviewed' : bid.status === 'DECLINED' || bid.status === 'PASSED' ? 'neutral' : 'calculation'}>{(c.standing as Readonly<Record<string, string>>)[bid.status] ?? bid.status}</Badge>
        <span className="text-muted-foreground">{t.fill(c.header.round, { round: process.round })}</span>
        {process.offerDeadline ? <span className="text-muted-foreground">{t.fill(c.header.due, { when: process.offerDeadline.slice(0, 16).replace('T', ' ') })}</span> : null}
        {/* How you would fund your offer (T-117): yours alone; the seller sees it, no other bidder does. */}
        <Link href={`/deals/${dealId}/financing`} className="ml-auto underline underline-offset-4">
          {c.header.financing}
        </Link>
      </div>

      {ndaPending ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{c.nda.title}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            <p className="whitespace-pre-wrap rounded-md border border-border bg-muted/30 p-3">{process.ndaText}</p>
            <p className="text-xs text-muted-foreground">{t.fill(c.nda.note, { company: pact.company })}</p>
            <form action={acceptNda.bind(null, dealId)}>
              <Button type="submit">{c.nda.accept}</Button>
            </form>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{c.seller.title}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {process.sharedSummary ? <p className="whitespace-pre-wrap">{process.sharedSummary}</p> : <p className="text-muted-foreground">{c.seller.noSummary}</p>}
              {process.dataRoomUrl ? (
                <p>
                  {c.seller.dataRoom}{' '}
                  <a href={process.dataRoomUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-ink hover:underline">
                    {process.dataRoomUrl}
                  </a>{' '}
                  <span className="text-xs text-muted-foreground">{c.seller.dataRoomNote}</span>
                </p>
              ) : null}
              {documents?.kind === 'ok' && documents.data.items.length > 0 ? (
                <div className="flex flex-col gap-1">
                  <span className="font-medium">{c.seller.documents}</span>
                  <ul className="list-disc pl-5">
                    {documents.data.items.map((document) => (
                      <li key={document.id}>
                        <a href={`/deals/${dealId}/documents/${document.id}/original`} className="hover:underline">
                          {document.fileName}
                        </a>{' '}
                        <span className="text-xs text-muted-foreground">{t.fill(c.seller.pages, { count: document.pageCount })}</span>
                        {live ? (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-xs text-indigo-ink">{t.fill(c.seller.commentOn, { document: document.fileName })}</summary>
                            <form action={commentOnDocument.bind(null, dealId, document.id, null)} className="mt-2 flex flex-col gap-2">
                              <div className="flex flex-wrap gap-2">
                                <input name="pageNumber" inputMode="numeric" placeholder={c.seller.pagePlaceholder} aria-label={t.fill(c.seller.pageIn, { document: document.fileName })} className="w-32 rounded-md border border-border bg-background px-2 py-1 text-sm" />
                                <input name="quote" placeholder={c.seller.passagePlaceholder} aria-label={t.fill(c.seller.passageIn, { document: document.fileName })} className="min-w-64 flex-1 rounded-md border border-border bg-background px-2 py-1 text-sm" />
                              </div>
                              <textarea name="body" rows={2} required aria-label={t.fill(c.seller.commentFor, { document: document.fileName })} className={inputClass} />
                              <div>
                                <Button type="submit" size="sm" variant="outline">
                                  {c.seller.send}
                                </Button>
                              </div>
                            </form>
                          </details>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <Pager label={c.seller.pagerLabel} base={`/deals/${dealId}/bid`} links={pagerLinks({ ...documents.data, itemCount: documents.data.items.length }, docsAt, keepParams(search), 'docs')} />
                </div>
              ) : null}
            </CardContent>
          </Card>

          {comments.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{c.comments.title}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                <p className="text-xs text-muted-foreground">{c.comments.note}</p>
                <CommentThreads comments={comments} reply={(comment) => commentOnDocument.bind(null, dealId, comment.documentId, comment.id)} replyLabel={c.comments.followUp} t={t} />
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{c.qa.title}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {questions.map((question) => (
                <div key={question.id} className="rounded-md border border-border p-3">
                  <p className="font-medium">{question.question}</p>
                  <p className="text-muted-foreground">{question.answer ?? c.qa.waiting}</p>
                </div>
              ))}
              {published.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <span className="text-xs uppercase tracking-wide text-muted-foreground">{c.qa.answeredToAll}</span>
                  {published.map((entry) => (
                    <div key={entry.id} className="rounded-md border border-border p-3">
                      <p className="font-medium">{entry.question}</p>
                      <p className="text-muted-foreground">{entry.answer}</p>
                    </div>
                  ))}
                </div>
              ) : null}
              {live ? (
                <form action={askQuestion.bind(null, dealId)} className="flex flex-col gap-2">
                  <textarea name="question" rows={2} required placeholder={c.qa.placeholder} aria-label={c.qa.aria} className={inputClass} />
                  <div>
                    <Button type="submit" size="sm" variant="outline">
                      {c.qa.ask}
                    </Button>
                  </div>
                </form>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{latest ? c.offer.titleExisting : c.offer.titleNew}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 text-sm">
              {offers.length > 0 ? (
                <ul className="flex flex-col gap-1">
                  {[...offers].reverse().map((offer) => (
                    <li key={offer.id} className={offer === latest ? 'font-medium' : 'text-muted-foreground'}>
                      {t.fill(c.offer.line, { version: offer.version, round: offer.round, date: offer.submittedAt.slice(0, 10), price: money(offer.currency, offer.price), structure: offer.structure })}
                      {offer.conditions ? t.fill(c.offer.conditions, { conditions: offer.conditions }) : ''}
                    </li>
                  ))}
                </ul>
              ) : null}
              {live ? (
                <form action={submitOffer.bind(null, dealId)} className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1">
                    {c.offer.price}
                    <input name="price" required inputMode="decimal" placeholder="25,000,000" defaultValue={latest?.price ?? ''} className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1">
                    {c.offer.currency}
                    <input name="currency" required pattern="[A-Z]{3}" defaultValue={latest?.currency ?? pact.currency} className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1">
                    {c.offer.preMoney}
                    <input name="preMoney" inputMode="decimal" defaultValue={latest?.preMoney ?? ''} className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1">
                    {c.offer.validUntil}
                    <input name="validUntil" type="date" defaultValue={latest?.validUntil ?? ''} className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    {c.offer.structure}
                    <input name="structure" required defaultValue={latest?.structure ?? ''} className={inputClass} />
                  </label>
                  <label className="flex flex-col gap-1 sm:col-span-2">
                    {c.offer.conditionsLabel}
                    <textarea name="conditions" rows={2} defaultValue={latest?.conditions ?? ''} className={inputClass} />
                  </label>
                  <div className="sm:col-span-2">
                    <Button type="submit">{latest ? c.offer.submitRevised : c.offer.submit}</Button>
                  </div>
                </form>
              ) : null}
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <span className="font-medium">{c.offer.files}</span>
                <BidFiles dealId={dealId} files={files} t={t} />
                {live ? (
                  <form action={attachFile.bind(null, dealId)} className="flex flex-col gap-2">
                    <FileDrop name="file" required accept=".pdf,.docx,.xlsx,.csv,.txt,.md" compact formats={['PDF', 'Word', 'Excel', 'CSV', 'Text']} hint={c.offer.attachNote} label={c.offer.fileAria} copy={t.m.common.fileDrop} />
                    <Button type="submit" size="sm" variant="outline" className="self-start">
                      {c.offer.attach}
                    </Button>
                  </form>
                ) : null}
              </div>
              {live ? (
                <form action={passBid.bind(null, dealId)} className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <input name="reason" placeholder={c.offer.reasonPlaceholder} aria-label={c.offer.reasonAria} className="w-80 rounded-md border border-border bg-background px-2 py-1" />
                  {/* Passing ends the bidder's access: confirmed first (T-213b item 16). */}
                  <ConfirmButton label={c.offer.pass} prompt={c.offer.passConfirm.prompt} note={c.offer.passConfirm.note} confirm={c.offer.passConfirm.confirm} cancel={c.offer.passConfirm.cancel} />
                </form>
              ) : null}
              {bid.status === 'WON' ? (
                <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-3">
                  <p className="font-medium">{c.offer.selected}</p>
                  <p>
                    {t.fill(c.offer.startLead, { your: c.offer.your, name: mine.data.handover?.sellerLeadName ?? c.offer.sellerLead })}
                  </p>
                  <form action={startLinkedPact.bind(null, dealId)}>
                    <Button type="submit">{c.offer.startPact}</Button>
                  </form>
                </div>
              ) : null}
              {bid.status === 'PASSED' && bid.passReason ? <p className="text-muted-foreground">{t.fill(c.offer.passed, { reason: bid.passReason })}</p> : null}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
