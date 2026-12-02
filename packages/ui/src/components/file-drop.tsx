'use client';

import { useId, useRef, useState, type DragEvent } from 'react';
import { cn } from '../utils';

/** The drop zone's words; the host passes the reader's language (these are the English defaults). */
export interface FileDropCopy {
  /** After the file's size, once one is chosen. */
  replace: string;
  choose: string;
  /** The button when several files may be chosen. */
  chooseMany: string;
  /** Several files chosen: "{count} files". */
  many: string;
  drop: string;
}

const ENGLISH: FileDropCopy = {
  replace: 'click or drop to replace',
  choose: 'Choose file',
  chooseMany: 'Choose files',
  many: '{count} files',
  drop: 'or drag and drop it here',
};

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`);

/**
 * An obvious file picker: a drop zone with a "Choose file" button that shows
 * the chosen file's name and size. It wraps a real `<input type="file">` (same
 * `name`, `accept`, `multiple` and `required`), so plain server-action forms keep
 * working. Every file picker in the app is one of these (T-213b; docs/ui-patterns.md).
 *
 * With `onFiles`, the host keeps the chosen files itself (a client-side list or
 * a parser): the zone hands them over and stays ready for more.
 */
export function FileDrop({
  name,
  accept,
  required,
  multiple,
  hint,
  formats,
  label,
  compact,
  onFiles,
  className,
  copy = ENGLISH,
}: {
  name?: string;
  /** Passed to the input, e.g. ".csv,text/csv". */
  accept: string;
  required?: boolean;
  multiple?: boolean;
  /** One line under the button, e.g. "CSV (UTF-8), up to 10 MB". */
  hint?: string;
  /** Short format badges, e.g. ["CSV"] or ["PDF", "Word", "Text"]. */
  formats?: readonly string[];
  /** The input's accessible name when the zone sits without a visible label. */
  label?: string;
  /** A smaller zone for a picker inside a short form (a row of fields). */
  compact?: boolean;
  /** The host takes the files (it lists or reads them); the zone does not show them. */
  onFiles?: (files: FileList) => void;
  className?: string;
  copy?: FileDropCopy;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<{ name: string; size: number }[]>([]);
  const [over, setOver] = useState(false);

  const take = (files: FileList | null | undefined) => {
    if (!files || files.length === 0) {
      setChosen([]);
      return;
    }
    if (onFiles) {
      onFiles(files);
      // The host keeps them; the same file can be chosen again.
      if (input.current) input.current.value = '';
      return;
    }
    setChosen(Array.from(files, (file) => ({ name: file.name, size: file.size })));
  };
  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setOver(false);
    const dropped = event.dataTransfer.files;
    if (!input.current || dropped.length === 0) return;
    if (!onFiles) input.current.files = multiple ? dropped : single(dropped);
    take(multiple || onFiles ? dropped : single(dropped));
  };
  const total = chosen.reduce((sum, file) => sum + file.size, 0);

  return (
    <label
      htmlFor={id}
      data-file-drop=""
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        'flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed text-center text-sm transition-colors focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2',
        compact ? 'px-4 py-4' : 'px-6 py-8',
        over ? 'border-indigo-ink bg-indigo/10' : chosen.length > 0 ? 'border-emerald-400 bg-emerald-50' : 'border-foreground/20 bg-mist hover:border-indigo-ink',
        className,
      )}
    >
      <input
        ref={input}
        id={id}
        name={name}
        type="file"
        accept={accept}
        required={required}
        multiple={multiple}
        aria-label={label}
        className="sr-only"
        onChange={(event) => take(event.target.files)}
      />
      {chosen.length === 1 ? (
        <>
          <span className="font-semibold text-foreground">{chosen[0]?.name}</span>
          <span className="text-xs text-slate-text">{size(total)} · {copy.replace}</span>
        </>
      ) : chosen.length > 1 ? (
        <>
          <span className="font-semibold text-foreground">{copy.many.replace('{count}', String(chosen.length))}</span>
          <span className="text-xs text-slate-text">{size(total)} · {copy.replace}</span>
        </>
      ) : (
        <>
          <span className="rounded-lg bg-navy px-4 py-2 font-semibold text-white">{multiple ? copy.chooseMany : copy.choose}</span>
          <span className="text-slate-text">{copy.drop}</span>
        </>
      )}
      {formats?.length || hint ? (
        <span className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted-foreground">
          {formats?.map((format) => (
            <span key={format} className="rounded-full border border-foreground/15 px-2 py-0.5 font-semibold">
              {format}
            </span>
          ))}
          {hint ? <span>{hint}</span> : null}
        </span>
      ) : null}
    </label>
  );
}

/** Only the first dropped file, for a single-file zone. */
function single(files: FileList): FileList {
  if (files.length <= 1 || typeof DataTransfer === 'undefined') return files;
  const transfer = new DataTransfer();
  const first = files[0];
  if (first) transfer.items.add(first);
  return transfer.files;
}
