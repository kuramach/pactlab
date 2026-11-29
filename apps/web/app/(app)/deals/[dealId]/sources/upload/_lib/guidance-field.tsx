'use client';

import { GUIDANCE_MAX_TEXT, GUIDANCE_STARTERS } from '@pactlab/domain';
import { Button } from '@pactlab/ui';
import { useState } from 'react';
import { sources } from '../../../../../../../messages/en/sources';

/** Anything the AI should know about the file (T-152), with one-click starters. Sent with the upload as `instructions`. */
export function GuidanceField({ defaultValue = '', copy = sources.guidanceField }: { defaultValue?: string; copy?: typeof sources.guidanceField }) {
  const [text, setText] = useState(defaultValue);
  const add = (starter: string) => setText((current) => (current.includes(starter) ? current : `${current.trim()}${current.trim() ? '. ' : ''}${starter}.`.slice(0, GUIDANCE_MAX_TEXT)));
  return (
    <div className="flex flex-col gap-2 text-sm">
      <label htmlFor="import-instructions" className="font-medium">
        {copy.question} <span className="font-normal text-muted-foreground">{copy.optional}</span>
      </label>
      <textarea
        id="import-instructions"
        name="instructions"
        rows={2}
        maxLength={GUIDANCE_MAX_TEXT}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={copy.placeholder}
        className="w-full rounded-md border border-border bg-background px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label={copy.starters}>
        {GUIDANCE_STARTERS.map((starter) => (
          <Button key={starter} type="button" size="sm" variant="outline" onClick={() => add(starter)}>
            {starter}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{copy.note}</p>
    </div>
  );
}
