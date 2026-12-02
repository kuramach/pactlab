import { D } from '@pactlab/calculations';
import { PM_LEASE_EVIDENCE, PM_RENT_ROLL_EVIDENCE } from '@pactlab/connectors';

/**
 * The signed lease files of the synthetic Briarwood accounts (T-201d): the documents a seller puts in the
 * data room beside the Buildium pull, written in the fixed sentences the multifamily lease-file reader
 * reads. Each file is the current renewal of a Commons lease, so it agrees with the system: same rent, the
 * term from the renewal to the system's end date, and the concession the system records. In
 * `briarwood-planted` one file grants a rent concession of 150.00 a month that the system records as none
 * (planted defect (e), a concession in a lease file missing from the rent roll). Every name ends "(synthetic)".
 */
export const PLANTED_CONCESSION = '150.00';
const FILES = 8;

type Pulled = { readonly evidenceType: string; readonly canonical: Readonly<Record<string, string | null>> };

const dollars = (value: string) => `$${new D(value).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

/** A renewal the system records cleanly: the rent changed on the lease's anniversary, by the 3% renewal, entered as it started. */
function cleanRenewal(c: Readonly<Record<string, string | null>>): boolean {
  const { start, rent_changed_on: changed, rent, previous_rent: previous, created_at: created } = c;
  if (c.property_ref !== 'P-1' || c.status !== 'ACTIVE' || !start || !changed || !rent || !previous || !created || !c.end) return false;
  if (changed <= start || changed.slice(4) !== start.slice(4)) return false;
  if (new D(rent).minus(new D(previous).times('1.03')).abs().gt('0.02')) return false;
  return Date.parse(created) - Date.parse(`${start}T00:00:00Z`) < 30 * 86_400_000;
}

/** The lease files for an account's pull, as Markdown pages split on `---page---` (the acceptance kit's PDF form). */
export function briarwoodLeaseFiles(records: readonly Pulled[], options: { readonly planted: boolean }): { fileName: string; markdown: string }[] {
  const unitOf = new Map(records.filter((r) => r.evidenceType === PM_RENT_ROLL_EVIDENCE).map((r) => [r.canonical.unit_ref ?? '', r.canonical.unit ?? '']));
  const eligible = records
    .filter((r) => r.evidenceType === PM_LEASE_EVIDENCE && cleanRenewal(r.canonical) && unitOf.get(r.canonical.unit_ref ?? ''))
    .map((r) => ({ c: r.canonical, unit: unitOf.get(r.canonical.unit_ref ?? '') as string }))
    .sort((a, b) => a.unit.localeCompare(b.unit));
  const conceded = eligible.find((e) => new D(e.c.concession_monthly ?? '0').gt(0));
  const chosen = [...eligible.slice(0, FILES), ...(conceded && !eligible.slice(0, FILES).includes(conceded) ? [conceded] : [])];
  const planted = options.planted ? chosen.find((e) => new D(e.c.concession_monthly ?? '0').isZero()) : undefined;
  return chosen.map((e) => {
    const concession = e === planted ? PLANTED_CONCESSION : new D(e.c.concession_monthly ?? '0').gt(0) ? new D(e.c.concession_monthly ?? '0').toFixed(2) : null;
    const markdown = [
      'Residential Lease Agreement (synthetic)',
      `This residential lease agreement is made between Briarwood Commons Owner LLC (synthetic), the landlord, and ${e.c.tenant_name ?? 'the resident (synthetic)'}, the resident.`,
      `The premises are Unit ${e.unit} at Briarwood Commons, a renewal of the resident's earlier lease of the same unit.`,
      `The term runs from ${e.c.rent_changed_on} to ${e.c.end}.`,
      '---page---',
      `The monthly rent is ${dollars(e.c.rent as string)}, due on the first day of each month.`,
      concession ? `The landlord grants a rent concession of ${dollars(concession)} a month for the term.` : 'No rent concession is granted.',
      'Signed by the landlord and the resident (synthetic).',
    ].join('\n');
    return { fileName: `lease-${e.unit}.pdf`, markdown };
  });
}
