'use client';

import { Badge, Button, fill, ProviderButton } from '@pactlab/ui';
import { documents } from '../../../../../messages/en/documents';
import { useRouter } from 'next/navigation';
import { readerDateTime, UTC_CLOCK, type ReaderClock } from '../../../../../lib/i18n/dates';
import { useEffect, useRef, useState } from 'react';
import { addChosenFiles, connectSource, disconnectSource, pickerFor, signInForFolder, syncSource, type RinseSyncSummary, type SourceSyncFile } from './actions';
import { FolderChooser } from './folder-chooser';
import { chooseDriveFiles } from './google-picker';
import { sortDocument } from './sorting';
import { formatNumber } from '@pactlab/domain';

export interface DocumentSourceView {
  readonly id: string;
  readonly provider: string;
  readonly providerLabel: string;
  readonly mode: 'FIXTURE' | 'LIVE';
  readonly displayName: string;
  readonly folder: string | null;
  readonly status: string;
  readonly lastSyncedAt: string | null;
  readonly lastSyncSummary: Readonly<Record<string, number>> | null;
  /** Reads with the organization's own sign-in (T-147), not a pasted token. */
  readonly viaOrganization?: boolean;
  /** How it reads: a person's own sign-in, the organization's, a pasted token, or synthetic data. */
  readonly kind?: 'PERSON' | 'ORGANIZATION' | 'TOKEN' | 'FIXTURE';
  readonly signedInAs?: string | null;
  /** Its files are shared with the deal (a seller's folder). */
  readonly shared?: boolean;
  readonly canDisconnect?: boolean;
  /** Google Drive through the picker: how many files were chosen, and whether this person may choose more. */
  readonly filesChosen?: number | null;
  readonly canChooseFiles?: boolean;
  /** OneDrive: no folder chosen yet; and whether this person may choose it. */
  readonly needsFolder?: boolean;
  readonly canChooseFolder?: boolean;
}

export interface SourcesView {
  readonly items: readonly DocumentSourceView[];
  readonly fixtureRooms: readonly { readonly id: string; readonly label: string }[];
  /** Providers the organization has signed in to (Settings → Document sources). */
  readonly signedIn?: readonly string[];
  /** Providers anyone here may sign in to for a folder (Pactlab's client is set up). */
  readonly providers?: readonly { readonly provider: 'google-drive' | 'onedrive'; readonly label: string; readonly organizationSignedIn: boolean }[];
  /** The seller's own view: what they connect is shared with the deal team. */
  readonly seller?: boolean;
}

/** How a source reads, in words. */
export function readsWith(source: DocumentSourceView, copy = documents.sourcesPanel): string | null {
  if (source.kind === 'PERSON') return source.signedInAs ? fill(copy.signedInAs, { name: source.signedInAs }) : copy.signedInFolder;
  if (source.kind === 'ORGANIZATION' || source.viaOrganization) return copy.organization;
  if (source.kind === 'TOKEN') return copy.token;
  return null;
}

export const OUTCOME: Record<SourceSyncFile['outcome'], string> = documents.sourcesPanel.outcome;

/** Why a file of a folder finished in Pactlab Rinse was handled as it was (T-178). */
export const RINSE_REASONS: Readonly<Record<string, string>> = documents.sourcesPanel.rinseReasons;

/** The manifest's account of the set, in a few lines: who prepared it, what was audited, what travels as a note. */
export function rinseLines(rinse: RinseSyncSummary, copy = documents.sourcesPanel): string[] {
  if (rinse.status === 'INVALID') return [copy.rinseInvalid];
  const lines = [
    fill(copy.rinseFinished, {
      by: rinse.set?.preparedBy ?? copy.rinseTheSeller,
      documents: fill(rinse.documents === 1 ? copy.documentsOne : copy.documentsMany, { count: rinse.documents }),
      audits: fill(rinse.audited === 1 ? copy.conversionsOne : copy.conversionsMany, { count: rinse.audited }),
    }),
    ...rinse.notedGaps.map((gap) => fill(copy.gapLine, { label: gap.label, state: gap.state === 'NOT_APPLICABLE' ? copy.gapNa : copy.gapNoted, note: gap.note ? fill(copy.gapNote, { note: gap.note }) : '' })),
    ...rinse.sourceDiscrepancies.map((item) =>
      fill(copy.discrepancy, { document: item.document, label: item.label, page: item.page, stated: item.stated, computed: item.computed, outcome: rinse.claimsWaitForDealTeam ? copy.dealTeamReviews : copy.draftedAsFinding }),
    ),
    ...rinse.handSourced.map((entry) => fill(copy.handSourced, { title: entry.title, where: entry.claimId ? copy.inRegister : copy.becomesClaim })),
  ];
  return lines;
}

const PROVIDERS = [
  { id: 'google-drive', label: 'Google Drive', folderHint: '' },
  { id: 'onedrive', label: 'OneDrive / SharePoint', folderHint: '<drive-id>/<folder-item-id>' },
] as const;

/**
 * What each provider reads, said where people choose it and on every source (Kumar, 2026-11-24). Google
 * Drive is read through Google's picker under `drive.file`: only the files chosen, never the rest of a
 * folder. OneDrive reads the whole folder, including files added later.
 */
export const GOOGLE_LIMIT = documents.sourcesPanel.googleLimit;
export const ONEDRIVE_READS = documents.sourcesPanel.onedriveReads;

/** What a source reads, in a few words, for its row. */
export function readsWhat(source: DocumentSourceView, copy = documents.sourcesPanel): string | null {
  if (source.provider === 'google-drive' && typeof source.filesChosen === 'number') return fill(source.filesChosen === 1 ? copy.chosenOne : copy.chosenMany, { count: source.filesChosen });
  if (source.provider === 'onedrive' && source.mode === 'LIVE') return source.needsFolder ? copy.noFolder : copy.wholeFolder;
  return null;
}

/** A folder as pasted: a Drive folder link becomes its id ("…/drive/folders/<id>?usp=sharing" → <id>); anything else as typed. */
export function folderFromInput(provider: string, text: string): string {
  const value = text.trim();
  if (provider !== 'google-drive') return value;
  const linked = /\/folders\/([A-Za-z0-9_-]{10,})/.exec(value) ?? /[?&]id=([A-Za-z0-9_-]{10,})/.exec(value);
  return linked?.[1] ?? value;
}

interface Row {
  readonly path: string;
  readonly outcome: SourceSyncFile['outcome'];
  /** A Rinse manifest settled what happened to it (kept at the source, a claim): not a refusal. */
  readonly settledByRinse?: boolean;
  message?: string;
  sorting?: boolean;
}

/**
 * Connected data rooms and drives (T-098). Pactlab reads them; it never
 * writes, moves or shares files at the source. "Sync now" reads new and
 * changed files, then the AI sorts each one as it does uploads.
 */
export function SourcesPanel({ dealId, sources, aiOn, justConnected = null, copy = documents.sourcesPanel, folderCopy = documents.folder, clock = UTC_CLOCK }: { dealId: string; sources: SourcesView; aiOn: boolean; justConnected?: string | null; copy?: typeof documents.sourcesPanel; folderCopy?: typeof documents.folder; clock?: ReaderClock }) {
  const router = useRouter();
  const [syncing, setSyncing] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [rinse, setRinse] = useState<RinseSyncSummary | null>(null);
  const [adding, setAdding] = useState(sources.items.length === 0);
  // The OneDrive source whose folder is being chosen in Pactlab's chooser.
  const [choosingFolder, setChoosingFolder] = useState<string | null>(null);
  // The deal team sorts what a seller connects, as with seller uploads.
  const sorting = aiOn && !sources.seller;

  const sync = async (sourceId: string) => {
    setSyncing(sourceId);
    setError(null);
    setRows([]);
    setRinse(null);
    const result = await syncSource(dealId, sourceId).catch(() => ({ kind: 'error' as const, message: copy.readFailed }));
    if (result.kind === 'error') {
      setError(result.message);
      setSyncing(null);
      return;
    }
    // Large rooms are read across syncs (T-126): say what is left, never stop silently.
    setProgress(
      [
        result.waiting > 0 ? fill(result.waiting === 1 ? copy.moreToReadOne : copy.moreToReadMany, { count: result.waiting }) : null,
        result.complete ? null : fill(copy.incomplete, { limit: formatNumber(result.listedLimit) }),
      ]
        .filter(Boolean)
        .join(' ') || null,
    );
    const changed = result.files.filter((file) => file.outcome !== 'UNCHANGED' && file.outcome !== 'WAITING');
    setRows(changed.map((file) => ({ path: file.path, outcome: file.outcome, ...(file.reason && (copy.rinseReasons as Record<string, string>)[file.reason] ? { message: copy.rinseReasons[file.reason as keyof typeof copy.rinseReasons], settledByRinse: file.outcome === 'SKIPPED' } : {}) })));
    setRinse(result.rinse);
    router.refresh();
    // Files the Rinse manifest filed keep the seller's classification; only the rest are sorted by the AI.
    const filed = new Set(result.rinse?.filed ?? []);
    if (sorting) {
      for (const file of changed) {
        if ((file.outcome !== 'NEW' && file.outcome !== 'UPDATED') || !file.documentId || filed.has(file.documentId)) continue;
        setRows((current) => current.map((row) => (row.path === file.path ? { ...row, sorting: true } : row)));
        const outcome = await sortDocument(dealId, file.documentId);
        setRows((current) => current.map((row) => (row.path === file.path ? { ...row, sorting: false, message: outcome.message } : row)));
        router.refresh();
      }
    }
    setSyncing(null);
  };
  // Google's picker, opened over the page with this person's own short-lived token; the chosen files are read next.
  const choose = async (sourceId: string) => {
    setError(null);
    const keys = await pickerFor(dealId, sourceId);
    if (keys.kind === 'error') {
      setError(keys.message);
      return;
    }
    let chosen: string[];
    try {
      chosen = await chooseDriveFiles(keys);
    } catch {
      setError(copy.pickerFailed);
      return;
    }
    if (chosen.length === 0) return;
    const added = await addChosenFiles(dealId, sourceId, chosen);
    if (added.kind === 'error') {
      setError(added.message);
      return;
    }
    await sync(sourceId);
  };
  const disconnect = async (sourceId: string) => {
    const result = await disconnectSource(dealId, sourceId);
    if (result.kind === 'error') setError(result.message);
    router.refresh();
  };

  // Back from signing in: Google Drive opens the picker to choose files; a OneDrive folder reads in by itself.
  const started = useRef(false);
  useEffect(() => {
    const source = justConnected ? sources.items.find((item) => item.id === justConnected && item.status === 'ACTIVE') : undefined;
    if (!source || started.current) return;
    started.current = true;
    if (source.canChooseFiles && !source.filesChosen) void choose(source.id);
    else if (source.canChooseFolder && source.needsFolder) setChoosingFolder(source.id);
    else void sync(source.id);
  }, [justConnected]);

  return (
    <div className="flex flex-col gap-3 text-sm">
      {sources.items.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {sources.items.map((source) => (
            <li key={source.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
              <span className="flex flex-col">
                <span className="font-medium">
                  {source.displayName} <span className="font-normal text-muted-foreground">· {source.providerLabel}{source.mode === 'FIXTURE' ? copy.synthetic : ''}</span>
                </span>
                {readsWith(source, copy) || source.shared ? (
                  <span className="text-xs text-muted-foreground">
                    {[readsWith(source, copy), source.shared ? copy.sharedWithTeam : null, source.status === 'DISABLED' ? copy.disconnected : null].filter(Boolean).join(' · ')}
                  </span>
                ) : null}
                {readsWhat(source, copy) ? <span className="text-xs text-muted-foreground">{readsWhat(source, copy)}</span> : null}
                <span className="text-xs text-muted-foreground">
                  {source.lastSyncedAt
                    ? fill(copy.lastRead, {
                        when: readerDateTime(source.lastSyncedAt, clock),
                        summary: source.lastSyncSummary
                          ? fill(copy.summary, {
                              added: source.lastSyncSummary['NEW'] ?? 0,
                              updated: source.lastSyncSummary['UPDATED'] ?? 0,
                              removed: source.lastSyncSummary['REMOVED'] ?? 0,
                              waiting: (source.lastSyncSummary['WAITING'] ?? 0) > 0 ? fill(copy.stillToRead, { count: source.lastSyncSummary['WAITING'] ?? 0 }) : '',
                              larger: source.lastSyncSummary['LISTING_COMPLETE'] === 0 ? copy.larger : '',
                            })
                          : '',
                      })
                    : copy.notRead}
                </span>
              </span>
              <span className="flex items-center gap-2">
                {source.canChooseFolder && source.needsFolder ? (
                  <Button type="button" size="sm" disabled={syncing !== null} onClick={() => setChoosingFolder(source.id)}>
                    {copy.chooseFolder}
                  </Button>
                ) : null}
                {source.canChooseFiles ? (
                  <Button type="button" size="sm" variant="outline" disabled={syncing !== null} onClick={() => void choose(source.id)}>
                    {copy.addFiles}
                  </Button>
                ) : null}
                {source.status === 'ACTIVE' && !source.needsFolder ? (
                  <Button type="button" size="sm" variant="outline" disabled={syncing !== null} onClick={() => void sync(source.id)}>
                    {syncing === source.id ? copy.reading : copy.syncNow}
                  </Button>
                ) : null}
                {source.canDisconnect ? (
                  <Button type="button" size="sm" variant="link" disabled={syncing !== null} onClick={() => void disconnect(source.id)}>
                    {copy.disconnect}
                  </Button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {choosingFolder ? (
        <FolderChooser
          copy={folderCopy}
          dealId={dealId}
          sourceId={choosingFolder}
          onChosen={() => {
            const id = choosingFolder;
            setChoosingFolder(null);
            router.refresh();
            void sync(id);
          }}
          onCancel={() => setChoosingFolder(null)}
        />
      ) : null}
      {error ? <p className="text-xs text-red-700">{error}</p> : null}
      {progress ? (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {progress}
        </p>
      ) : null}

      {rinse ? (
        <ul role="status" aria-label={copy.manifestAria} className="flex flex-col gap-1 rounded-md border border-border px-3 py-2 text-xs">
          {rinseLines(rinse, copy).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}

      {rows.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border" aria-label={copy.foundAria} aria-live="polite">
          {rows.map((row) => (
            <li key={row.path} className="flex flex-col gap-1 px-3 py-2">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{row.path}</span>
                <Badge variant={row.settledByRinse ? 'reviewed' : row.outcome === 'REJECTED' || row.outcome === 'SKIPPED' ? 'danger' : row.outcome === 'REMOVED' ? 'draft' : 'reviewed'}>
                  {row.sorting ? copy.readingWhat : row.settledByRinse ? copy.handled : copy.outcome[row.outcome]}
                </Badge>
              </span>
              {row.message ? <span className="text-xs text-muted-foreground">{row.message}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}

      {adding ? (
        <ConnectForm
          dealId={dealId}
          fixtureRooms={sources.fixtureRooms}
          signedIn={sources.signedIn ?? []}
          providers={sources.providers ?? []}
          seller={sources.seller ?? false}
          copy={copy}
          onDone={(id) => {
            setAdding(false);
            // A OneDrive folder through the organization's sign-in: choose it right away.
            if (id) setChoosingFolder(id);
          }}
        />
      ) : (
        <Button variant="link" size="sm" className="self-start" type="button" onClick={() => setAdding(true)}>
          {copy.connectAnother}
        </Button>
      )}
    </div>
  );
}

function ConnectForm({
  dealId,
  fixtureRooms,
  signedIn,
  providers,
  seller,
  copy,
  onDone,
}: {
  dealId: string;
  fixtureRooms: SourcesView['fixtureRooms'];
  signedIn: readonly string[];
  providers: NonNullable<SourcesView['providers']>;
  seller: boolean;
  copy: typeof documents.sourcesPanel;
  onDone: (sourceId?: string) => void;
}) {
  const router = useRouter();
  const offered = PROVIDERS.filter((provider) => providers.some((entry) => entry.provider === provider.id));
  const [kind, setKind] = useState<'fixture' | 'google-drive' | 'onedrive'>(offered[0]?.id ?? (fixtureRooms.length > 0 ? 'fixture' : 'google-drive'));
  const [room, setRoom] = useState(fixtureRooms[0]?.id ?? '');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = PROVIDERS.find((provider) => provider.id === kind);
  // OneDrive through the organization's sign-in, when there is one: no second sign-in.
  const organization = kind === 'onedrive' && signedIn.includes('onedrive');
  const displayName = name.trim() || (seller ? copy.myDocuments : copy.dataRoom);

  const connect = async (useOrganization: boolean) => {
    setBusy(true);
    setError(null);
    if (kind === 'fixture') {
      const result = await connectSource(dealId, { provider: 'vdr', mode: 'FIXTURE', displayName: fixtureRooms.find((r) => r.id === room)?.label ?? copy.syntheticRoom, folder: room });
      setBusy(false);
      if (result.kind === 'error') setError(result.message);
      else {
        onDone();
        router.refresh();
      }
      return;
    }
    if (useOrganization) {
      const result = await connectSource(dealId, { provider: 'onedrive', mode: 'LIVE', displayName, folder: '' });
      setBusy(false);
      if (result.kind === 'error') setError(result.message);
      else {
        onDone(result.id);
        router.refresh();
      }
      return;
    }
    // Off to Google or Microsoft to sign in; back here to pick files (Google) or a folder (OneDrive).
    const result = await signInForFolder(dealId, { provider: kind, displayName, folder: '' });
    setBusy(false);
    setError(result.message);
  };

  if (offered.length === 0 && fixtureRooms.length === 0) {
    return <p className="text-xs text-muted-foreground">{copy.notSetUp}</p>;
  }
  return (
    <div className="flex flex-col gap-3 rounded-md border border-dashed border-border p-3">
      <div className="flex flex-col gap-2">
        <span className="font-medium">{copy.addFrom}</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={copy.addFrom}>
          {offered.map((provider) => (
            <Button key={provider.id} type="button" size="sm" role="radio" aria-checked={kind === provider.id} variant={kind === provider.id ? 'default' : 'outline'} onClick={() => setKind(provider.id)}>
              {provider.label}
            </Button>
          ))}
          {fixtureRooms.length > 0 ? (
            <Button type="button" size="sm" role="radio" aria-checked={kind === 'fixture'} variant={kind === 'fixture' ? 'default' : 'outline'} onClick={() => setKind('fixture')}>
              {copy.testRoom}
            </Button>
          ) : null}
        </div>
      </div>
      {kind === 'fixture' ? (
        <select value={room} onChange={(event) => setRoom(event.target.value)} aria-label={copy.testRoom} className="rounded-md border border-border bg-background px-2 py-1">
          {fixtureRooms.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.label}
            </option>
          ))}
        </select>
      ) : (
        <>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {copy.name}
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder={seller ? copy.myDocuments : copy.dataRoom} aria-label={copy.nameAria} className="rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground" />
          </label>
          <p role="note" className={`rounded-md px-3 py-2 text-xs ${kind === 'google-drive' ? 'border border-amber-200 bg-amber-50 text-amber-950' : 'bg-muted text-foreground'}`}>
            {kind === 'google-drive' ? copy.googleLimit : copy.onedriveReads}
          </p>
          <p className="text-xs text-muted-foreground">
            {seller ? copy.sellerVisible : ''}{copy.onlyReads}
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {kind === 'fixture' ? (
          <Button type="button" size="sm" disabled={busy || !room} onClick={() => void connect(false)}>
            {busy ? copy.connecting : copy.connect}
          </Button>
        ) : organization ? (
          <>
            <ProviderButton size="sm" provider={kind} action="connect" disabled={busy} onClick={() => void connect(true)} label={busy ? copy.connecting : fill(copy.connectNamed, { provider: live?.label ?? '' })} />
            <Button type="button" size="sm" variant="link" disabled={busy} onClick={() => void connect(false)}>
              {copy.differentAccount}
            </Button>
          </>
        ) : (
          // Off to Google or Microsoft to sign in: OneDrive's is Sign in with Microsoft as published (T-203).
          <ProviderButton size="sm" provider={kind} action="sign-in" disabled={busy} onClick={() => void connect(false)} label={busy ? copy.opening : fill(copy.connectNamed, { provider: live?.label ?? '' })} />
        )}
        {error ? <span className="text-xs text-red-700">{error}</span> : null}
      </div>
    </div>
  );
}
