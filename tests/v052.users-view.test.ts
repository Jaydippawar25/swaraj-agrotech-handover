import { describe, it, expect } from 'vitest';
import {
  displayName,
  manageLabel,
  memberName,
  rankLines,
  roleBadgeVariant,
  roleLabel,
  sponsorLabel,
  statusBadgeVariant,
  statusLabel,
  userActions,
} from '../lib/users/users-view';

/** v0.5.2 (B) — the Users table's cell text and per-row actions (`lib/users/users-view.ts`). */

describe('roles', () => {
  it('capitalises the stored role for display only', () => {
    expect(roleLabel('client')).toBe('Client');
    expect(roleLabel('admin')).toBe('Admin');
    expect(roleLabel('superadmin')).toBe('Superadmin');
  });

  it('keeps the badge colours', () => {
    expect(roleBadgeVariant('superadmin')).toBe('gold');
    expect(roleBadgeVariant('admin')).toBe('silver');
    expect(roleBadgeVariant('client')).toBe('success');
  });
});

describe('status', () => {
  it('labels Active, Suspended, otherwise Unknown', () => {
    expect(statusLabel('active')).toBe('Active');
    expect(statusLabel('suspended')).toBe('Suspended');
    expect(statusLabel(null)).toBe('Unknown');
    expect(statusLabel(undefined)).toBe('Unknown');
    expect(statusLabel('archived')).toBe('Unknown');
    expect(statusBadgeVariant('active')).toBe('success');
    expect(statusBadgeVariant('suspended')).toBe('danger');
    expect(statusBadgeVariant(null)).toBe('platinum');
  });
});

describe('rank lines', () => {
  it('the rank or "No rank", with "{n} in team" (singular and plural)', () => {
    expect(rankLines({ roles: ['client'], rankName: 'Gold', activeMembers: 112 })).toEqual({ rank: 'Gold', team: '112 in team' });
    expect(rankLines({ roles: ['client'], rankName: null, activeMembers: 1 })).toEqual({ rank: 'No rank', team: '1 in team' });
    expect(rankLines({ roles: ['client'], rankName: null, activeMembers: 0 })).toEqual({ rank: 'No rank', team: '0 in team' });
    expect(rankLines({ roles: ['client', 'admin'], rankName: 'Silver', activeMembers: 12500 })).toEqual({ rank: 'Silver', team: '12,500 in team' });
    expect(rankLines({ roles: ['client'] })).toEqual({ rank: 'No rank', team: '0 in team' });
  });

  it('"—" and no team line for someone without the client role', () => {
    expect(rankLines({ roles: ['admin'], rankName: 'Gold', activeMembers: 5 })).toEqual({ rank: '—', team: null });
    expect(rankLines({ roles: [] })).toEqual({ rank: '—', team: null });
  });
});

describe('names', () => {
  it('member, display and sponsor labels', () => {
    expect(memberName({ name: 'Asha' })).toBe('Asha');
    expect(memberName({ name: '  ' })).toBe('—');
    expect(memberName({ name: null })).toBe('—');
    expect(displayName({ uid: 'abcdefghij', name: '', email: 'a@x.in' })).toBe('a@x.in');
    expect(displayName({ uid: 'abcdefghij', name: null, email: null })).toBe('abcdefgh');
    expect(manageLabel({ uid: 'u1', name: 'Asha', email: 'a@x.in' })).toBe('Manage Asha');
    expect(manageLabel({ uid: 'u1', name: '', email: 'a@x.in' })).toBe('Manage a@x.in');
    expect(sponsorLabel({ sponsorId: null })).toBe('—');
    expect(sponsorLabel({ sponsorId: 'sponsor123456', sponsorName: 'Ravi' })).toBe('Ravi');
    expect(sponsorLabel({ sponsorId: 'sponsor123456', sponsorName: null })).toBe('sponsor1');
  });
});

describe('actions per row', () => {
  const client = { uid: 'c1', roles: ['client'], status: 'active' };
  const ids = (a: ReturnType<typeof userActions>) => a.map((x) => x.id);

  it('admin caller: Suspend or Activate only', () => {
    const admin = { uid: 'a1', isSuperadmin: false };
    expect(userActions(client, admin)).toEqual([{ id: 'status', label: 'Suspend', variant: 'danger' }]);
    // v0.5.3 fix 5 (pre-approved): a plain admin reactivates an admin's suspension only.
    expect(userActions({ ...client, status: 'suspended', suspendedByRole: 'admin' }, admin)).toEqual([{ id: 'status', label: 'Activate', variant: 'default' }]);
  });

  it('superadmin caller: status, Change roles and Change sponsor', () => {
    expect(userActions(client, { uid: 's1', isSuperadmin: true })).toEqual([
      { id: 'status', label: 'Suspend', variant: 'danger' },
      { id: 'roles', label: 'Change roles', variant: 'default' },
      { id: 'sponsor', label: 'Change sponsor', variant: 'default' },
    ]);
  });

  it('self: no status change; a superadmin still edits roles and sponsor of a non-superadmin self', () => {
    expect(userActions(client, { uid: 'c1', isSuperadmin: false })).toEqual([]);
    expect(ids(userActions({ uid: 'x1', roles: ['admin', 'client'], status: 'active' }, { uid: 'x1', isSuperadmin: true }))).toEqual(['roles', 'sponsor']);
  });

  it('superadmin target: nothing, whoever asks', () => {
    const target = { uid: 's2', roles: ['superadmin', 'client'], status: 'active' };
    expect(userActions(target, { uid: 'a1', isSuperadmin: false })).toEqual([]);
    expect(userActions(target, { uid: 's1', isSuperadmin: true })).toEqual([]);
    expect(userActions({ ...target, uid: 's1' }, { uid: 's1', isSuperadmin: true })).toEqual([]);
  });

  it('a row without an id offers nothing', () => {
    expect(userActions({ ...client, uid: '' }, { uid: 's1', isSuperadmin: true })).toEqual([]);
  });
});
