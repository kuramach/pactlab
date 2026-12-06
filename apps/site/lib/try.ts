import { COMPANY_TYPE_LABELS, demoDataFiles, demoDataFolderUrl, PACK_IDS, PACKS, type PackId } from '@pactlab/domain';
import { en, type Messages } from '../messages/en/ui';
import { fill } from './i18n/localize';
import type { IconName } from './icons';
import { PUBLISHED_INDUSTRIES } from './industry-stories';

/**
 * "Try it with synthetic data" (Kumar, 2026-11-13): pick a deal, download its synthetic data
 * room and extracts from the public demo data, and follow the steps. Every name and figure in
 * the files is invented; nothing here is a customer's.
 */
export interface TryStep {
  readonly icon: IconName;
  readonly title: string;
  readonly where: string;
  /** The pact section the step happens on (a `DEAL_SECTION_RULES` path), checked by a test so the steps follow the app (T-124). */
  readonly section?: string;
  readonly do: readonly string[];
  readonly see: string;
}

export interface TryPack {
  readonly slug: string;
  readonly name: string;
  readonly type: PackId;
  readonly folderUrl: string;
  readonly dataRoomUrl: string;
  readonly extracts: readonly { label: string; fileName: string; url: string }[];
}

/** The packs people can try: the released ones the site shows, each with its demo files. */
export const TRY_PACKS: readonly TryPack[] = PUBLISHED_INDUSTRIES.flatMap((industry) => {
  const type = PACK_IDS.find((id) => PACKS[id].slug === industry.slug);
  if (!type) return [];
  const files = demoDataFiles(type);
  return [{ slug: industry.slug, name: industry.name, type, folderUrl: demoDataFolderUrl(type), dataRoomUrl: files.dataRoom, extracts: files.extracts }];
});

export const findTryPack = (slug: string) => TRY_PACKS.find((pack) => pack.slug === slug);

/** The walk through one deal, from an empty account to terms, with what each step shows, in the reader's words (T-214l). */
export function trySteps(pack: TryPack, words: Messages['tryPage']['steps'] = en.tryPage.steps): readonly TryStep[] {
  const label = COMPANY_TYPE_LABELS[pack.type];
  const raise = pack.type === 'VENTURE_RAISE';
  const { download, organization, start, upload, review, price, terms, spvSeat, spvPublish } = words;
  // A pooled vehicle (T-141): after the findings, investors are seated and shown a published view.
  const spvSteps: readonly TryStep[] = [
    { icon: 'UserCheck', title: spvSeat.title, where: spvSeat.where, section: '/spv', do: spvSeat.do, see: spvSeat.see },
    { icon: 'EyeOff', title: spvPublish.title, where: spvPublish.where, section: '/spv', do: spvPublish.do, see: spvPublish.see },
  ];
  const count = pack.extracts.length;
  const steps: readonly TryStep[] = [
    {
      icon: 'Database',
      title: download.title,
      where: download.where,
      do: [fill(count === 1 ? download.getOne : download.getOther, { count }), download.keep],
      see: download.see,
    },
    { icon: 'Users', title: organization.title, where: organization.where, do: organization.do, see: organization.see },
    {
      icon: 'Handshake',
      title: raise ? start.titleRaise : start.title,
      where: start.where,
      do: raise ? start.doRaise : start.do.map((line) => fill(line, { label })),
      see: fill(start.see, { label }),
    },
    { icon: 'FileText', title: upload.title, where: upload.where, section: '/documents', do: upload.do, see: upload.see },
    {
      icon: 'Layers',
      title: words.import.title,
      where: words.import.where,
      section: '/sources',
      do: pack.extracts.map((extract) => fill(words.import.line, { label: extract.label, file: extract.fileName })),
      see: words.import.see,
    },
    { icon: 'ClipboardList', title: review.title, where: review.where, section: '/findings', do: review.do, see: review.see },
    {
      icon: 'Calculator',
      title: raise ? price.titleRaise : price.title,
      where: raise ? price.whereRaise : price.where,
      section: raise ? '/raise' : '/valuation',
      do: raise ? price.doRaise : price.do,
      see: raise ? price.seeRaise : price.see,
    },
    {
      icon: 'Signature',
      title: raise ? terms.titleRaise : terms.title,
      where: raise ? terms.whereRaise : terms.where,
      section: raise ? '/raise' : '/terms',
      do: raise ? terms.doRaise : terms.do,
      see: raise ? terms.seeRaise : terms.see,
    },
  ];
  return pack.type === 'STARTUP_SPV' ? [...steps.slice(0, 6), ...spvSteps] : steps;
}
