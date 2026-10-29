import { describe, it, expect } from 'vitest';
import {
  deriveDeliveryActor,
  validateDeliveryActor,
  validateDeliveryTransition,
  type DeliveryActor,
} from '../lib/order-transitions';
import {
  DAY_MS,
  autoConfirmAtMillis,
  autoConfirmCutoffMillis,
  isDueForAutoConfirm,
  isValidAutoConfirmDays,
  millisOf,
  resolveAutoConfirmDays,
  shippedAtMillis,
  usesUpdatedAtFallback,
} from '../lib/delivery-config';

/**
 * M5.2 B4 — P4 pure rules (plan §4.1, SI-11).
 *
 * `validateDeliveryTransition` (sequence) is unchanged and pinned by
 * tests/m31.transitions.test.ts; this file covers the new actor check, the
 * server-side actor derivation, and the auto-confirm date helpers.
 */

describe('validateDeliveryActor — the matrix', () => {
  const MATRIX: Array<[DeliveryActor, string, boolean]> = [
    ['seller', 'shipped', true],
    ['admin', 'shipped', true],
    ['buyer', 'shipped', false],
    ['system', 'shipped', false],
    ['seller', 'delivered', false],
    ['admin', 'delivered', true],
    ['buyer', 'delivered', true],
    ['system', 'delivered', true],
    ['seller', 'pending', false],
    ['admin', 'pending', false],
    ['buyer', 'pending', false],
    ['system', 'pending', false],
  ];

  it.each(MATRIX)('%s → %s: %s', (actor, next, allowed) => {
    expect(validateDeliveryActor(actor, next).valid).toBe(allowed);
  });

  it('the seller is told the buyer confirms', () => {
    expect(validateDeliveryActor('seller', 'delivered').error).toMatch(/buyer confirms receipt/);
  });
});

describe('deriveDeliveryActor — server-side, seller first', () => {
  const order = { sellerId: 's1', buyerId: 'b1' };

  it('the seller is "seller"', () => {
    expect(deriveDeliveryActor({ uid: 's1', roles: ['client'] }, order)).toBe('seller');
  });

  it('a seller holding an admin or superadmin role is still "seller"', () => {
    expect(deriveDeliveryActor({ uid: 's1', roles: ['admin', 'client'] }, order)).toBe('seller');
    expect(deriveDeliveryActor({ uid: 's1', roles: ['superadmin'] }, order)).toBe('seller');
  });

  it('an admin or superadmin who is not the seller is "admin"', () => {
    expect(deriveDeliveryActor({ uid: 'a1', roles: ['admin'] }, order)).toBe('admin');
    expect(deriveDeliveryActor({ uid: 'a1', roles: ['superadmin'] }, order)).toBe('admin');
  });

  it('the buyer is "buyer"', () => {
    expect(deriveDeliveryActor({ uid: 'b1', roles: ['client'] }, order)).toBe('buyer');
  });

  it('anyone else is null', () => {
    expect(deriveDeliveryActor({ uid: 'x', roles: ['client'] }, order)).toBeNull();
    expect(deriveDeliveryActor({ uid: 'x', roles: [] }, {})).toBeNull();
  });
});

describe('both checks together', () => {
  // [actor, current, next, sequence ok, actor ok]
  it.each([
    ['seller', 'pending', 'shipped', true, true],
    ['seller', 'shipped', 'delivered', true, false],
    ['buyer', 'shipped', 'delivered', true, true],
    ['buyer', 'pending', 'shipped', true, false],
    ['buyer', 'pending', 'delivered', false, true],
    ['admin', 'shipped', 'delivered', true, true],
    ['system', 'shipped', 'delivered', true, true],
  ] as Array<[DeliveryActor, string, string, boolean, boolean]>)(
    '%s %s → %s: sequence %s, actor %s',
    (actor, current, next, sequenceOk, actorOk) => {
      expect(validateDeliveryTransition('paid', current, next).valid).toBe(sequenceOk);
      expect(validateDeliveryActor(actor, next).valid).toBe(actorOk);
    }
  );
});

describe('delivery-config — settings/delivery', () => {
  // v0.5.1 fix 4 (pre-approved): the minimum is 1, so 0 moves from valid to invalid.
  it('whole numbers 1–30 only', () => {
    for (const ok of [1, 7, 30]) expect(isValidAutoConfirmDays(ok)).toBe(true);
    for (const bad of [0, -1, 31, 2.5, '7', null, undefined, Number.NaN]) expect(isValidAutoConfirmDays(bad)).toBe(false);
  });

  it('the default is 7 when the document or the field is missing; an invalid value is null', () => {
    expect(resolveAutoConfirmDays(undefined)).toBe(7);
    expect(resolveAutoConfirmDays({})).toBe(7);
    expect(resolveAutoConfirmDays({ autoConfirmDays: 0 })).toBeNull();
    expect(resolveAutoConfirmDays({ autoConfirmDays: 31 })).toBeNull();
  });
});

describe('delivery-config — dates', () => {
  const T = Date.UTC(2026, 8, 29);
  const stamp = (ms: number) => ({ toMillis: () => ms });

  it('millisOf reads Timestamps, Dates, ISO strings and numbers', () => {
    expect(millisOf(stamp(T))).toBe(T);
    expect(millisOf(new Date(T))).toBe(T);
    expect(millisOf(new Date(T).toISOString())).toBe(T);
    expect(millisOf(T)).toBe(T);
    expect(millisOf(undefined)).toBeNull();
    expect(millisOf('not a date')).toBeNull();
  });

  it('shippedAt wins; an order without it falls back to updatedAt', () => {
    expect(usesUpdatedAtFallback({ shippedAt: stamp(T) })).toBe(false);
    expect(usesUpdatedAtFallback({})).toBe(true);
    expect(shippedAtMillis({ shippedAt: stamp(T), updatedAt: stamp(T + DAY_MS) })).toBe(T);
    expect(shippedAtMillis({ updatedAt: stamp(T + DAY_MS) })).toBe(T + DAY_MS);
  });

  it('cutoff = now − N days; due means shipped at or before it', () => {
    const now = T + 7 * DAY_MS;
    const cutoff = autoConfirmCutoffMillis(now, 7);
    expect(cutoff).toBe(T);
    expect(isDueForAutoConfirm({ shippedAt: stamp(T) }, cutoff)).toBe(true);
    expect(isDueForAutoConfirm({ shippedAt: stamp(T + 1) }, cutoff)).toBe(false);
    expect(isDueForAutoConfirm({}, cutoff)).toBe(false);
  });

  it('auto-confirms on shipped + N days', () => {
    expect(autoConfirmAtMillis({ shippedAt: stamp(T) }, 7)).toBe(T + 7 * DAY_MS);
    expect(autoConfirmAtMillis({ updatedAt: stamp(T) }, 0)).toBe(T);
    expect(autoConfirmAtMillis({}, 7)).toBeNull();
  });
});
