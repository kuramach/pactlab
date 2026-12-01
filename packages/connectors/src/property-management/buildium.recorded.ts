/**
 * A recorded-response set for live Buildium (T-201b), built from synthetic data in the shapes Buildium's OpenAPI
 * document gives (`AccountInfoMessage`, `RentalMessage`, `RentalUnitMessage`, `LeaseMessage`, `LeaseRentMessage`,
 * `LeaseTransactionMessage`, `LeaseOutstandingBalanceMessage`, `BankAccountMessage`, `BankAccountDepositMessage`,
 * `GLAccountMessage`, `GeneralLedgerMessage`). Never real customer data: every name ends "(synthetic)", and the
 * contact and bank-number fields are filled only to prove the adapter never keeps them.
 *
 * `recordedBuildiumFetch` answers like `api.buildium.com`: the documented headers, `offset`/`limit` paging with
 * `X-Total-Count`, 401 for an unknown key. Tests and the e2e stub server replay it; CI never calls Buildium.
 */
export const RECORDED_BUILDIUM_KEY = { clientId: 'synthetic-client-0001', clientSecret: 'synthetic-secret-0001' } as const;
export const RECORDED_BUILDIUM_ACCOUNT = { Id: 500100, CompanyName: 'Larkspur Property Management (synthetic)' } as const;

const UNITS = 24;
const BEDS = ['OneBed', 'TwoBed', 'ThreeBed'] as const;

function account() {
  return { ...RECORDED_BUILDIUM_ACCOUNT, Url: 'https://larkspur-synthetic.managebuilding.com', Contact: { Email: 'office@example.invalid', Phone: { Number: '555-0100' } }, AccountingSettings: { DefaultAccountingBasis: 'Accrual', FiscalYearEndMonth: 12, FiscalYearEndDay: 31 } };
}
function rentals() {
  return [{ Id: 9001, Name: 'Larkspur Court (synthetic)', StructureDescription: 'Garden', NumberUnits: UNITS, IsActive: true, OperatingBankAccountId: 7001, Reserve: 0, Address: { AddressLine1: '1 Example Way', City: 'Springfield', State: 'IL', PostalCode: '00000', Country: 'UnitedStates' }, YearBuilt: 1998, RentalType: 'Residential', RentalSubType: 'MultiFamily', RentalManager: null }];
}
function units() {
  return Array.from({ length: UNITS }, (_, i) => ({
    Id: 20000 + i,
    PropertyId: 9001,
    BuildingName: i < 12 ? 'A' : 'B',
    UnitNumber: `${i < 12 ? 'A' : 'B'}-${101 + (i % 12)}`,
    Description: null,
    MarketRent: [1400, 1800, 2200][i % 3],
    Address: null,
    UnitBedrooms: BEDS[i % 3],
    UnitBathrooms: 'OneBath',
    UnitSize: [650, 900, 1150][i % 3],
    IsUnitListed: false,
    IsUnitOccupied: i % 8 !== 7,
  }));
}
const occupied = (i: number) => i % 8 !== 7;
const rentOf = (i: number) => [1350, 1750, 2150][i % 3] as number;
function leases() {
  return Array.from({ length: UNITS }, (_, i) => i)
    .filter(occupied)
    .map((i) => ({
      Id: 30000 + i,
      PropertyId: 9001,
      UnitId: 20000 + i,
      UnitNumber: `${i < 12 ? 'A' : 'B'}-${101 + (i % 12)}`,
      LeaseFromDate: '2025-06-01',
      LeaseToDate: '2026-05-31',
      LeaseType: 'Fixed',
      LeaseStatus: 'Active',
      IsEvictionPending: false,
      TermType: 'Standard',
      RenewalOfferStatus: null,
      CurrentTenants: [
        {
          Id: 40000 + i,
          FirstName: `Tenant${i}`,
          LastName: 'Example (synthetic)',
          Email: `tenant${i}@example.invalid`,
          AlternateEmail: null,
          PhoneNumbers: [{ Number: '555-0199', Type: 'Cell' }],
          DateOfBirth: '1990-01-01',
          TaxId: '000-00-0000',
          Address: { AddressLine1: '1 Example Way' },
        },
      ],
      CurrentNumberOfOccupants: 1,
      AccountDetails: { SecurityDeposit: 500, Rent: rentOf(i) },
      Cosigners: [],
      AutomaticallyMoveOutTenants: false,
      CreatedDateTime: '2025-05-20T15:00:00Z',
      LastUpdatedDateTime: '2025-05-20T15:00:00Z',
      MoveOutData: [],
      PaymentDueDay: 1,
      Tenants: [{ Id: 40000 + i, Status: 'Active', MoveInDate: '2025-06-01' }],
    }));
}
function rentHistory(leaseId: number) {
  const i = leaseId - 30000;
  return [{ Id: 60000 + i, StartDate: '2025-06-01', EndDate: null, TotalAmount: rentOf(i), RentCycle: 'Monthly', BackdateCharges: false, CreatedDateTime: '2025-05-20T15:00:00Z', CreatedByUserId: 1, Charges: [{ Id: 1, GLAccountId: 8001, Amount: rentOf(i), Memo: 'Rent', FirstChargeDate: '2025-06-01', PostDaysInAdvance: 0, DueOnDayOfTheMonth: 1 }] }];
}
const MONTHS = ['2026-09', '2026-10', '2026-11'];
function transactions(leaseId: number) {
  const i = leaseId - 30000;
  return MONTHS.flatMap((month, m) => [
    { Id: leaseId * 10 + m * 2, Date: `${month}-01`, TransactionType: 'Charge', TransactionTypeEnum: 'Charge', TotalAmount: rentOf(i), CheckNumber: null, LeaseId: leaseId, PayeeTenantId: null, PaymentMethod: null, Journal: { Memo: 'Rent', Lines: [] } },
    { Id: leaseId * 10 + m * 2 + 1, Date: `${month}-03`, TransactionType: 'Payment', TransactionTypeEnum: 'Payment', TotalAmount: rentOf(i), CheckNumber: null, LeaseId: leaseId, PayeeTenantId: 40000 + i, PaymentMethod: 'ElectronicPayment', Journal: { Memo: 'Payment', Lines: [] } },
  ]);
}
function balances() {
  return [{ LeaseId: 30001, PropertyId: 9001, UnitId: 20001, Balance0To30Days: 0, Balance31To60Days: 1750, Balance61To90Days: 0, BalanceOver90Days: 0, TotalBalance: 1750, Balances: [], PastDueEmailSentDate: null, EvictionPendingDate: null, IsNoticeGiven: false }];
}
function bankAccounts() {
  return [{ Id: 7001, GLAccount: { Id: 8100 }, Name: 'Operating (synthetic)', Description: null, BankAccountType: 'Checking', Country: 'UnitedStates', AccountNumber: 'xxxxxx1234', RoutingNumber: '000000000', IsActive: true, Balance: 10000, AccountNumberUnmasked: '000001234' }];
}
function deposits() {
  return MONTHS.map((month, m) => ({ Id: 70000 + m, EntryDate: `${month}-05`, Memo: 'Rent deposit', TotalAmount: 36000, Lines: [], PaymentTransactionIds: [] }));
}
function glAccounts() {
  return [
    { Id: 8001, AccountNumber: '4000', Name: 'Rent Income', Type: 'Income', SubType: 'Income', IsActive: true },
    { Id: 8002, AccountNumber: '4100', Name: 'Late Fee Income', Type: 'Income', SubType: 'Income', IsActive: true },
    { Id: 8003, AccountNumber: '6000', Name: 'Repairs', Type: 'Expense', SubType: 'OperatingExpenses', IsActive: true },
    { Id: 8100, AccountNumber: '1000', Name: 'Operating Cash', Type: 'Asset', SubType: 'CurrentAsset', IsActive: true },
  ];
}
function generalLedger(query: URLSearchParams) {
  const month = (query.get('startdate') ?? '').slice(0, 7);
  if (!MONTHS.includes(month)) return [];
  const ids = query.getAll('glaccountids');
  const rows = [
    { GLAccountId: 8001, GLAccountName: 'Rent Income', BeginningBalance: 0, TotalAmount: -36300, Entries: [] },
    { GLAccountId: 8002, GLAccountName: 'Late Fee Income', BeginningBalance: 0, TotalAmount: -150, Entries: [] },
    { GLAccountId: 8003, GLAccountName: 'Repairs', BeginningBalance: 0, TotalAmount: 9200.5, Entries: [] },
  ];
  return rows.filter((row) => ids.includes(String(row.GLAccountId)));
}

function page(rows: readonly unknown[], query: URLSearchParams): Response {
  const offset = Number(query.get('offset') ?? '0');
  const limit = Number(query.get('limit') ?? '50');
  return new Response(JSON.stringify(rows.slice(offset, offset + limit)), { status: 200, headers: { 'Content-Type': 'application/json', 'X-Total-Count': String(rows.length) } });
}

/** A fetch that answers like `api.buildium.com` from the synthetic set; anything off the set answers 404. */
export function recordedBuildiumFetch(options: { readonly key?: { readonly clientId: string; readonly clientSecret: string } } = {}): typeof fetch {
  const key = options.key ?? RECORDED_BUILDIUM_KEY;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const headers = new Headers(init?.headers);
    if (url.host !== 'api.buildium.com' || (init?.method ?? 'GET') !== 'GET') return new Response('', { status: 404 });
    if (headers.get('x-buildium-client-id') !== key.clientId || headers.get('x-buildium-client-secret') !== key.clientSecret)
      return new Response(JSON.stringify({ UserMessage: 'The API key couldn’t be authorized.' }), { status: 401 });
    const path = url.pathname;
    const q = url.searchParams;
    if (path === '/v1/administration/account') return new Response(JSON.stringify(account()), { status: 200 });
    if (path === '/v1/rentals') return page(rentals(), q);
    if (path === '/v1/rentals/units') return page(units(), q);
    if (path === '/v1/leases') return page(leases(), q);
    if (path === '/v1/leases/outstandingbalances') return page(balances(), q);
    if (path === '/v1/bankaccounts') return page(bankAccounts(), q);
    if (path === '/v1/glaccounts') return page(glAccounts(), q);
    if (path === '/v1/generalledger') return page(generalLedger(q), q);
    const rent = /^\/v1\/leases\/(\d+)\/rent$/.exec(path);
    if (rent) return page(rentHistory(Number(rent[1])), q);
    const tx = /^\/v1\/leases\/(\d+)\/transactions$/.exec(path);
    if (tx) return page(transactions(Number(tx[1])), q);
    if (/^\/v1\/bankaccounts\/7001\/deposits$/.test(path)) return page(deposits(), q);
    return new Response('', { status: 404 });
  }) as typeof fetch;
}
