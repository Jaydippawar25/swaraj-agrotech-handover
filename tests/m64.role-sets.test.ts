import { describe, it, expect, vi } from 'vitest';

// `sanitizeRoles` is pure; its module also holds the token check, so the
// Admin SDK it imports is stubbed (never called here).
vi.mock('@/lib/firebase-admin', () => ({ auth: {}, db: {} }));

import {
  GRANTABLE_ROLE_SETS,
  ROLE_SET_IDS,
  ROLE_SETS,
  isGrantableRoleSet,
  roleSetOf,
  roleSetRoles,
} from '../lib/roles';
import { sanitizeRoles } from '../lib/server-guards';
import { roleChoiceChanges, roleEditorStart, roleSetBadges } from '../lib/users/users-view';
import { ROLE_SETS as MIGRATION_ROLE_SETS } from '../scripts/migrate/m64-roles.mjs';

/**
 * M6.4 E1 — the three role sets (plan §2.1, decision 1, SI-28): `lib/roles.ts`
 * and what the Users page and Settings show for them (`lib/users/users-view.ts`,
 * UX §2.1). Pure: no Firebase (the Admin SDK module is stubbed above).
 */

describe('the canonical sets', () => {
  it('are exactly ["client"], ["admin","client"], ["superadmin"], with the ids in the same order', () => {
    expect(ROLE_SETS).toEqual([['client'], ['admin', 'client'], ['superadmin']]);
    expect(ROLE_SET_IDS).toEqual(['client', 'admin_client', 'superadmin']);
    expect(GRANTABLE_ROLE_SETS).toEqual(['client', 'admin_client']);
  });

  it('are each already in sanitizeRoles\' canonical order (one stored spelling per set)', () => {
    for (const set of ROLE_SETS) {
      const sanitized = sanitizeRoles([...set].reverse());
      expect(sanitized).toEqual({ ok: true, roles: set });
    }
  });

  it('roleSetRoles gives each set\'s roles, as a fresh copy', () => {
    expect(roleSetRoles('client')).toEqual(['client']);
    expect(roleSetRoles('admin_client')).toEqual(['admin', 'client']);
    expect(roleSetRoles('superadmin')).toEqual(['superadmin']);
    roleSetRoles('client').push('admin');
    expect(ROLE_SETS[0]).toEqual(['client']);
  });

  it('the roles migration keeps the same three sets', () => {
    expect(MIGRATION_ROLE_SETS).toEqual(ROLE_SETS);
  });
});

describe('roleSetOf', () => {
  it.each([
    [['client'], 'client'],
    [['admin', 'client'], 'admin_client'],
    [['superadmin'], 'superadmin'],
  ])('%j is %s', (roles, id) => {
    expect(roleSetOf(roles)).toBe(id);
  });

  it.each([
    ['legacy Admin only', ['admin']],
    ['a set in another order', ['client', 'admin']],
    ['superadmin with client', ['superadmin', 'client']],
    ['superadmin with admin', ['superadmin', 'admin']],
    ['all three', ['superadmin', 'admin', 'client']],
    ['duplicates', ['client', 'client']],
    ['an unknown role', ['owner']],
    ['empty', []],
    ['a string', 'client'],
    ['null', null],
    ['undefined', undefined],
    ['an object', { client: true }],
    ['a number in the list', [1]],
  ])('%s is no set (null)', (_label, roles) => {
    expect(roleSetOf(roles)).toBeNull();
  });

  it('only Client and Admin + client are grantable', () => {
    expect(isGrantableRoleSet(['client'])).toBe(true);
    expect(isGrantableRoleSet(['admin', 'client'])).toBe(true);
    expect(isGrantableRoleSet(['superadmin'])).toBe(false);
    expect(isGrantableRoleSet(['admin'])).toBe(false);
    expect(isGrantableRoleSet(['client', 'admin'])).toBe(false);
    expect(isGrantableRoleSet(undefined)).toBe(false);
  });
});

describe('the badges (UX §2.1: Client · Admin + client · Superadmin · Admin (old))', () => {
  it('one badge per set', () => {
    expect(roleSetBadges(['client'])).toEqual([{ label: 'Client', variant: 'success' }]);
    expect(roleSetBadges(['admin', 'client'])).toEqual([{ label: 'Admin + client', variant: 'silver' }]);
    expect(roleSetBadges(['superadmin'])).toEqual([{ label: 'Superadmin', variant: 'gold' }]);
  });

  it('a legacy ["admin"] is "Admin (old)"', () => {
    expect(roleSetBadges(['admin'])).toEqual([{ label: 'Admin (old)', variant: 'warning' }]);
  });

  it('anything else keeps one badge per role, never claiming a set', () => {
    expect(roleSetBadges(['superadmin', 'client'])).toEqual([
      { label: 'Superadmin', variant: 'gold' },
      { label: 'Client', variant: 'success' },
    ]);
    expect(roleSetBadges(['client', 'admin']).map((b) => b.label)).toEqual(['Client', 'Admin']);
    expect(roleSetBadges(undefined)).toEqual([]);
    expect(roleSetBadges([])).toEqual([]);
  });
});

describe('the role editor (UX §2.1 states)', () => {
  it('opens on the current set, with no notice', () => {
    expect(roleEditorStart(['client'])).toEqual({ choice: 'client', legacy: false });
    expect(roleEditorStart(['admin', 'client'])).toEqual({ choice: 'admin_client', legacy: false });
  });

  it('opens a legacy ["admin"] on Admin + client, with the legacy notice', () => {
    expect(roleEditorStart(['admin'])).toEqual({ choice: 'admin_client', legacy: true });
  });

  it('opens another account holding admin on Admin + client, without the Admin-only notice', () => {
    expect(roleEditorStart(['client', 'admin'])).toEqual({ choice: 'admin_client', legacy: false });
    expect(roleEditorStart(undefined)).toEqual({ choice: 'client', legacy: false });
  });

  it('Save is disabled while the choice is the current set, and enabled for a legacy account', () => {
    expect(roleChoiceChanges(['client'], 'client')).toBe(false);
    expect(roleChoiceChanges(['client'], 'admin_client')).toBe(true);
    expect(roleChoiceChanges(['admin', 'client'], 'admin_client')).toBe(false);
    expect(roleChoiceChanges(['admin', 'client'], 'client')).toBe(true);
    expect(roleChoiceChanges(['admin'], 'admin_client')).toBe(true);
    expect(roleChoiceChanges(['client', 'admin'], 'admin_client')).toBe(true);
  });
});
