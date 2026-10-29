import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fake, db, FakeTxn } from './helpers/fake-firestore';

vi.mock('@/lib/firebase-admin', async () => await import('./helpers/fake-firestore'));

import { readMoneySettings, writeMoneySettings } from '../lib/money-settings-server';
import type { MoneySettingName } from '../lib/types';

/**
 * M6.3 D2 — the money settings store and its change log (plan "Shared", Rev 5;
 * SI-25). Every write logs who, when, before and after, in the same transaction.
 */

const write = (name: string, next: Record<string, unknown>, opts: { byUid: string; reason?: string }) =>
  db.runTransaction(async (t: FakeTxn) =>
    writeMoneySettings(t as unknown as FirebaseFirestore.Transaction, name as MoneySettingName, next, opts)
  );

const logEntries = () => fake.committed.filter((w) => w.path.startsWith('moneySettingsLog/'));

beforeEach(() => fake.reset());

describe('writeMoneySettings', () => {
  it('the first write logs before null, the after, the uid and the time, in the same transaction', async () => {
    const steps = { steps: [{ id: 's1', name: 'Bronze', minMembers: 25, reward: { type: 'wallet', amountPaise: 100000 } }] };
    const { before } = await write('ranks', steps, { byUid: 'super1' });

    expect(before).toBeNull();
    expect(fake.transactions).toBe(1);
    expect(fake.txnLog()).toEqual([
      'txn-get:moneySettings/ranks',
      'set:moneySettings/ranks',
      expect.stringMatching(/^set:moneySettingsLog\//),
    ]);
    expect(fake.docs.get('moneySettings/ranks')).toEqual({ ...steps, updatedAt: 'TIMESTAMP', updatedBy: 'super1' });
    expect(logEntries()).toHaveLength(1);
    expect(logEntries()[0].data).toEqual({ setting: 'ranks', before: null, after: steps, byUid: 'super1', at: 'TIMESTAMP' });
  });

  it('a later write logs the previous settings as before, without the bookkeeping fields', async () => {
    await write('adminPool', { minBp: 600, maxBp: 800 }, { byUid: 'super1' });
    await write('adminPool', { minBp: 600, maxBp: 750 }, { byUid: 'super2' });

    const second = logEntries()[1].data;
    expect(second).toEqual({
      setting: 'adminPool',
      before: { minBp: 600, maxBp: 800 },
      after: { minBp: 600, maxBp: 750 },
      byUid: 'super2',
      at: 'TIMESTAMP',
    });
  });

  it('stores the reason, trimmed, when one is given', async () => {
    await write('adminPool', { manual: [] }, { byUid: 'super1', reason: '  Left the company.  ' });
    expect(logEntries()[0].data.reason).toBe('Left the company.');
  });

  it('no reason means no reason field', async () => {
    await write('adminPool', { manual: [] }, { byUid: 'super1' });
    expect('reason' in logEntries()[0].data).toBe(false);
  });

  it.each([
    ['an empty reason', { byUid: 'super1', reason: '   ' }, /reason/],
    ['a reason over 200 characters', { byUid: 'super1', reason: 'x'.repeat(201) }, /reason/],
    ['no uid', { byUid: '' }, /uid/],
  ])('refuses %s and writes nothing', async (_name, opts, message) => {
    await expect(write('ranks', { steps: [] }, opts)).rejects.toThrow(message);
    expect(fake.committed).toEqual([]);
  });

  it('refuses an unknown setting name', async () => {
    await expect(write('commission', {}, { byUid: 'super1' })).rejects.toThrow(/Unknown money setting/);
    expect(fake.committed).toEqual([]);
  });
});

describe('readMoneySettings', () => {
  it('returns null before anything is saved, then the settings without bookkeeping', async () => {
    expect(await readMoneySettings('ranks')).toBeNull();
    await write('ranks', { steps: [] }, { byUid: 'super1' });
    expect(await readMoneySettings('ranks')).toEqual({ steps: [] });
  });
});
