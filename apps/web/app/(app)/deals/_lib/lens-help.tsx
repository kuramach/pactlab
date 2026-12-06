import type { LensHelpView } from '@pactlab/contracts';
import type { Messages } from '../../../../lib/i18n';

export type LensWords = Messages['lenses'];

/**
 * A lens's help (T-218): what it checks, when it applies, an example, the evidence it asks for and what changes when
 * it is on. The words are the lens registry's own (`packages/domain/src/packs/lenses.ts`), rendered unchanged here, the
 * one place every surface shows them: pact creation, the pact's settings and the organization's defaults.
 */
export function LensHelp({ lens, words }: { lens: LensHelpView; words: LensWords }) {
  return (
    <div className="flex flex-col gap-2 text-sm" data-lens-help={lens.id}>
      <p>{lens.introduction}</p>
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted-foreground">{words.help.appliesWhen}</dt>
        <dd>{lens.appliesWhen}</dd>
        <dt className="text-muted-foreground">{words.help.example}</dt>
        <dd className="italic">{lens.example}</dd>
        <dt className="text-muted-foreground">{words.help.evidenceAsked}</dt>
        <dd>{lens.evidenceAsked}</dd>
        <dt className="text-muted-foreground">{words.help.whenOn}</dt>
        <dd>{lens.whenOn}</dd>
      </dl>
    </div>
  );
}
