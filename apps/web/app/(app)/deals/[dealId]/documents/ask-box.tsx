'use client';

import { Badge, Button, fill } from '@pactlab/ui';
import Link from 'next/link';
import { useActionState } from 'react';
import { documents } from '../../../../../messages/en/documents';
import { askQuestion, type AskCoverage, type AskState } from './actions';

/** One page of the library: what a question can be narrowed to. */
export interface AskChoice {
  readonly id: string;
  readonly fileName: string;
}

/** Ask across the deal's documents. Answers carry citations and say what was searched; unsupported claims are withheld. */
export function AskBox({ dealId, choices = [], copy = documents.ask }: { dealId: string; choices?: readonly AskChoice[]; copy?: typeof documents.ask }) {
  const [state, action, pending] = useActionState<AskState, FormData>(askQuestion.bind(null, dealId), { kind: 'idle' });
  const answered = state.kind === 'answer' && state.claims.length > 0;
  // Over a partial read, an unanswered question may be in pages that were not read: offer to narrow it.
  const narrowing = state.kind === 'answer' && !answered && state.coverage?.partial === true ? state.coverage : null;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <form action={action} className="flex flex-col gap-2 sm:flex-row">
        <input
          name="question"
          placeholder={copy.placeholder}
          className="w-full rounded-md border border-border bg-background px-3 py-2 focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <Button type="submit" disabled={pending}>
          {pending ? copy.asking : copy.ask}
        </Button>
      </form>
      {state.kind === 'error' ? <p className="text-amber-900">{state.message}</p> : null}
      {state.kind === 'answer' ? (
        <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
          <p className="font-medium">{state.question}</p>
          {state.claims.length === 0 ? (
            <p className="text-muted-foreground">
              {state.coverage?.partial
                ? copy.noAnswerPartial
                : copy.noAnswer}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {state.claims.map((claim, index) => (
                <li key={index} className="flex flex-col gap-1">
                  <span>{claim.statement}</span>
                  <span className="flex flex-wrap gap-1">
                    {claim.citations.map((citation, position) => (
                      <Link
                        key={position}
                        href={`/deals/${dealId}/documents?documentId=${citation.documentId}&page=${citation.pageNumber}`}
                      >
                        <Badge variant="evidence">
                          {fill(copy.citation, { name: citation.documentName ?? copy.document, page: citation.pageNumber })}
                        </Badge>
                      </Link>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {state.coverage ? <CoverageNote coverage={state.coverage} copy={copy} /> : null}
          {narrowing ? <NarrowForm action={action} pending={pending} question={state.question} coverage={narrowing} choices={choices} copy={copy} /> : null}
          <p className="text-xs text-muted-foreground">
            {state.model ? fill(copy.aiGenerated, { model: state.model }) : copy.noPages}
            {state.withheld > 0 ? fill(copy.withheld, { count: state.withheld }) : ''}
            {state.languageLabel ? ` · ${state.languageLabel}` : ''}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/** What was searched and which pages were read. */
export function CoverageNote({ coverage, copy = documents.ask }: { coverage: AskCoverage; copy?: typeof documents.ask }) {
  return (
    <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-xs">
      <span className="font-medium">{coverage.summary}</span>
      {coverage.partial && coverage.documents.length > 0 ? (
        <ul className="flex flex-col gap-0.5 text-muted-foreground">
          {coverage.documents.map((document) => (
            <li key={document.documentId}>
              {fill(copy.pages, { name: document.documentName, pages: document.pageNumbers.join(', ') })}
            </li>
          ))}
          {coverage.moreDocuments > 0 ? <li>{fill(copy.moreDocuments, { count: coverage.moreDocuments })}</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

/** Ask the same question of chosen documents, which can then be read whole. */
export function NarrowForm({
  action,
  pending,
  question,
  coverage,
  choices,
  copy = documents.ask,
}: {
  action: (formData: FormData) => void;
  pending: boolean;
  question: string;
  coverage: AskCoverage;
  choices: readonly AskChoice[];
  copy?: typeof documents.ask;
}) {
  const options = new Map<string, string>(coverage.documents.map((document) => [document.documentId, document.documentName]));
  for (const choice of choices) if (!options.has(choice.id)) options.set(choice.id, choice.fileName);
  if (options.size === 0) return null;
  return (
    <form action={action} className="flex flex-col gap-2 border-t border-border pt-3">
      <input type="hidden" name="question" value={question} />
      <span className="font-medium">{copy.narrow}</span>
      <div className="flex flex-col gap-1">
        {[...options].map(([id, name]) => (
          <label key={id} className="flex items-center gap-2">
            <input type="checkbox" name="documentId" value={id} /> {name}
          </label>
        ))}
      </div>
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? copy.asking : copy.askThese}
        </Button>
      </div>
    </form>
  );
}
