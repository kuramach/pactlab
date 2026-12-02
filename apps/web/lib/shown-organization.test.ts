import { describe, expect, it } from 'vitest';
import type { MeOrganization, SessionContext } from './session';
import { shownOrganization } from './shown-organization';

const base = { kind: 'signed-in' as const, demo: false, displayName: 'Sam', email: null, locale: null, operator: false, permissions: new Set<never>() };
const host: MeOrganization = { id: 'h', name: 'Charlie Advisory (guest)', slug: '', auth0OrganizationId: null, authMethod: 'EMAIL_CODE', role: 'MEMBER', permissions: [] };

describe('the organization shown as the person’s own (T-213a)', () => {
  it('a guest sees their own organization, and the host only as the one they are a guest of', () => {
    const session = { ...base, organization: host, guest: true, homeOrganizationName: 'Loopwise (synthetic)', hostOrganizationName: 'Charlie Advisory' } satisfies SessionContext;
    expect(shownOrganization(session)).toEqual({ name: 'Loopwise (synthetic)', guestOf: 'Charlie Advisory' });
  });

  it('a member sees their active organization', () => {
    const session = { ...base, organization: { ...host, name: 'Charlie Advisory' }, guest: false, homeOrganizationName: null, hostOrganizationName: null } satisfies SessionContext;
    expect(shownOrganization(session)).toEqual({ name: 'Charlie Advisory', guestOf: null });
  });

  it('signed out shows nothing', () => {
    expect(shownOrganization({ kind: 'signed-out', permissions: new Set() })).toEqual({ name: null, guestOf: null });
  });
});
