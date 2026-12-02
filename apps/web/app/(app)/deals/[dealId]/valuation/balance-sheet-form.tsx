'use client';

import { BALANCE_SHEET_CATEGORIES, type BalanceSheetItemView } from '@pactlab/contracts';
import { Button, DateField, type DateFieldClock } from '@pactlab/ui';
import { useActionState, useState, useTransition } from 'react';
import { valuation } from '../../../../../messages/en/valuation';
import { loadPageText } from './balance-sheet-actions';
import { CATEGORY_LABELS, EMPTY_ITEM_FORM, KIND_LABELS, percentOf, REPAYMENT_LABELS, type ItemFormState } from './balance-sheet-form-state';

const inputClass = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring';
const errorClass = 'border-red-500 ring-1 ring-red-500';

/**
 * Record or revise a cash, debt or debt-like item. A refused save keeps every
 * typed value and marks the field to fix; "Show page text" lists the page's
 * lines so the exact quote is picked, not retyped.
 */
export function BalanceSheetItemForm({
  action,
  dealId,
  documents,
  currency,
  item,
  submitLabel,
  copy = valuation.balanceSheetForm,
  clock,
}: {
  action: (state: ItemFormState, data: FormData) => Promise<ItemFormState>;
  dealId: string;
  documents: readonly { id: string; fileName: string; pageCount: number }[];
  currency: string;
  item?: BalanceSheetItemView;
  submitLabel: string;
  copy?: typeof valuation.balanceSheetForm;
  /** The reader's clock (`t.clock`): typed dates are read back in their language. */
  clock: DateFieldClock;
}) {
  const [state, formAction, saving] = useActionState(action, EMPTY_ITEM_FORM);
  const value = (field: string, fallback: string) => state.values?.[field] ?? fallback;
  const [documentId, setDocumentId] = useState(value('documentId', item?.citation.documentId ?? ''));
  const [pageNumber, setPageNumber] = useState(value('pageNumber', String(item?.citation.pageNumber ?? 1)));
  const [quote, setQuote] = useState(value('quote', item?.citation.quote ?? ''));
  const [lines, setLines] = useState<string[] | null>(null);
  const [pageMessage, setPageMessage] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const bad = (field: string) => (state.error?.field === field ? errorClass : '');
  // Loan terms are shown for debt items only.
  const [kind, setKind] = useState(value('kind', item?.kind ?? 'DEBT'));
  const terms = item?.terms;
  const termValue = (field: string, fallback: string | null | undefined) => value(field, fallback ?? '');

  const showPage = () =>
    startLoading(async () => {
      const result = await loadPageText(dealId, documentId, Number(pageNumber));
      if (!result.ok) {
        setLines(null);
        setPageMessage(result.message);
        return;
      }
      setPageMessage(null);
      setLines(result.text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length >= 12));
    });

  return (
    // Remount on each refusal so inputs show the values that were sent.
    <form key={JSON.stringify(state.values)} action={formAction} className="mt-3 grid gap-3 sm:grid-cols-2">
      {state.error ? (
        <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 sm:col-span-2">
          {copy.notSaved.replace('{message}', state.error.message)}
        </p>
      ) : null}
      {item ? (
        <input type="hidden" name="expectedVersion" value={item.version} />
      ) : (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {copy.kind}
          <select name="kind" className={`${inputClass} ${bad('kind')}`} value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="CASH">{copy.cash}</option>
            <option value="DEBT">{copy.debt}</option>
            <option value="DEBT_LIKE">{copy.debtLike}</option>
          </select>
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.category}
        <select name="category" required className={`${inputClass} ${bad('category')}`} defaultValue={value('category', item?.category ?? 'TERM_LOAN')}>
          {(Object.keys(BALANCE_SHEET_CATEGORIES) as (keyof typeof BALANCE_SHEET_CATEGORIES)[])
            .filter((kind) => !item || kind === item.kind)
            .map((kind) => (
              <optgroup key={kind} label={KIND_LABELS[kind]}>
                {BALANCE_SHEET_CATEGORIES[kind].map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_LABELS[category]}
                  </option>
                ))}
              </optgroup>
            ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.label}
        <input name="label" required maxLength={200} defaultValue={value('label', item?.label ?? '')} placeholder={copy.labelPlaceholder} className={`${inputClass} ${bad('label')}`} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.amount}
        <input name="amount" required inputMode="decimal" defaultValue={value('amount', item?.amount ?? '')} placeholder={copy.amountPlaceholder} className={`${inputClass} ${bad('amount')}`} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.currency}
        <input name="currency" required defaultValue={value('currency', item?.currency ?? currency)} className={`${inputClass} ${bad('currency')}`} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.asOf}
        <DateField name="asOf" required defaultValue={value('asOf', item?.asOf ?? '')} className={`${inputClass} ${bad('asOf')}`} clock={clock} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.note}
        <input name="note" maxLength={1000} defaultValue={value('note', item?.note ?? '')} className={`${inputClass} ${bad('note')}`} />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.document}
        <select name="documentId" required className={`${inputClass} ${bad('documentId')}`} value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
          <option value="" disabled>
            {copy.choose}
          </option>
          {documents.map((doc) => (
            <option key={doc.id} value={doc.id}>
              {copy.pages.replace('{name}', doc.fileName).replace('{count}', String(doc.pageCount))}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {copy.page}
        <span className="flex gap-2">
          <input name="pageNumber" type="number" min={1} required value={pageNumber} onChange={(event) => setPageNumber(event.target.value)} className={`${inputClass} ${bad('pageNumber')}`} />
          <Button type="button" size="sm" variant="outline" onClick={showPage} disabled={!documentId || loading}>
            {loading ? copy.loading : copy.showPageText}
          </Button>
        </span>
      </label>
      {pageMessage ? <p className="text-sm text-muted-foreground sm:col-span-2">{pageMessage}</p> : null}
      {lines ? (
        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg border border-border p-2 text-sm sm:col-span-2">
          <span className="text-xs text-muted-foreground">{copy.pickLine}</span>
          {lines.map((line, index) => (
            <button
              key={`${index}-${line}`}
              type="button"
              onClick={() => setQuote(line)}
              className={`rounded px-2 py-1 text-left hover:bg-muted ${quote === line ? 'bg-indigo/10 font-semibold' : ''}`}
            >
              {line}
            </button>
          ))}
        </div>
      ) : null}
      <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
        {copy.quote}
        <input
          name="quote"
          required
          minLength={12}
          maxLength={600}
          value={quote}
          onChange={(event) => setQuote(event.target.value)}
          placeholder={copy.quotePlaceholder}
          className={`${inputClass} ${bad('quote')}`}
        />
      </label>
      {kind === 'DEBT' ? (
        <fieldset className="grid gap-3 rounded-lg border border-border p-3 sm:col-span-2 sm:grid-cols-2">
          <legend className="px-1 text-sm font-semibold">{copy.loanTerms}</legend>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {copy.lender}
            <input name="lender" maxLength={200} defaultValue={termValue('lender', terms?.lender)} className={`${inputClass} ${bad('lender')}`} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {copy.interestRate}
            <input name="interestRatePercent" inputMode="decimal" placeholder={copy.interestRatePlaceholder} defaultValue={termValue('interestRatePercent', percentOf(terms?.interestRate ?? null)?.replace(' %', ''))} className={`${inputClass} ${bad('interestRatePercent')}`} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {copy.rateType}
            <select name="rateType" defaultValue={termValue('rateType', terms?.rateType)} className={`${inputClass} ${bad('rateType')}`}>
              <option value="">—</option>
              <option value="FIXED">{copy.fixed}</option>
              <option value="FLOATING">{copy.floating}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {copy.rateReference}
            <input name="rateReference" maxLength={120} placeholder={copy.rateReferencePlaceholder} defaultValue={termValue('rateReference', terms?.rateReference)} className={`${inputClass} ${bad('rateReference')}`} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {copy.maturityDate}
            <DateField name="maturityDate" defaultValue={termValue('maturityDate', terms?.maturityDate)} className={`${inputClass} ${bad('maturityDate')}`} clock={clock} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            {copy.repayment}
            <select name="repayment" defaultValue={termValue('repayment', terms?.repayment)} className={`${inputClass} ${bad('repayment')}`}>
              <option value="">—</option>
              {Object.entries(REPAYMENT_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
            {copy.covenants}
            <input name="covenantNote" maxLength={1000} placeholder={copy.covenantsPlaceholder} defaultValue={termValue('covenantNote', terms?.covenantNote)} className={`${inputClass} ${bad('covenantNote')}`} />
          </label>
        </fieldset>
      ) : null}
      {item ? (
        <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
          {copy.whyChanged}
          <input name="reason" required minLength={3} maxLength={1000} defaultValue={value('reason', '')} className={`${inputClass} ${bad('reason')}`} />
        </label>
      ) : null}
      <div>
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? copy.saving : submitLabel}
        </Button>
      </div>
    </form>
  );
}
