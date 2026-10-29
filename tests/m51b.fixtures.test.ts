import { describe, it, expect, beforeAll } from 'vitest';
import {
  DATASETS,
  assertEmulatorOnly,
  clearEmulator,
  getEmulatorDb,
  loadExpected,
  loadFixture,
  readAuditDataset,
  resolveProjectId,
  seedDataset,
} from '../scripts/audit/seed-emulator.mjs';
import { runAllChecks } from '../scripts/audit/m51a-checks.mjs';

/**
 * Plan §7.10 / §8.1 — fixture reproducibility.
 *
 * Seeds each committed dataset into the Firestore emulator and asserts the audit
 * reproduces exactly the outcome recorded in `expected.json`. Reads only
 * committed files: no scratchpad, no `audit/live/` output, no developer-specific
 * state, no absolute paths.
 *
 * Runs under `npm run test:rules`, where the emulator is already up.
 */

const expected = loadExpected();

/** Emulator round-trips are slower than vitest's 5s default. */
const EMULATOR_TIMEOUT_MS = 30000;

describe('M5.1b fixtures — emulator-only guards', () => {
  it('refuses to seed when FIRESTORE_EMULATOR_HOST is unset', () => {
    const saved = process.env.FIRESTORE_EMULATOR_HOST;
    delete process.env.FIRESTORE_EMULATOR_HOST;
    try {
      expect(() => assertEmulatorOnly()).toThrow(/FIRESTORE_EMULATOR_HOST is not set/);
    } finally {
      if (saved !== undefined) process.env.FIRESTORE_EMULATOR_HOST = saved;
    }
  });

  it('refuses to seed a project whose id does not start with "demo-"', () => {
    const saved = process.env.FIRESTORE_EMULATOR_HOST;
    process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
    try {
      expect(() => assertEmulatorOnly('swaraj-agrotech')).toThrow(/Refusing to seed project/);
      expect(() => assertEmulatorOnly('my-prod-project')).toThrow(/demo-/);
    } finally {
      if (saved === undefined) delete process.env.FIRESTORE_EMULATOR_HOST;
    }
  });

  it('accepts a demo project id', () => {
    process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
    expect(assertEmulatorOnly('demo-swaraj-agrotech')).toBe('demo-swaraj-agrotech');
  });

  it('resolves the emulator project from .firebaserc', () => {
    expect(resolveProjectId()).toMatch(/^demo-/);
  });

  it('rejects an unknown dataset name', () => {
    expect(() => loadFixture('nope')).toThrow(/Unknown dataset/);
  });

  it('ships exactly the two documented datasets, both parseable', () => {
    expect(DATASETS).toEqual(['anomaly', 'clean']);
    for (const d of DATASETS) {
      const f = loadFixture(d);
      expect(f.users, `${d}.json must define users`).toBeTruthy();
      expect(Object.keys(f.users).length).toBeGreaterThan(0);
    }
  });
});

describe('M51b fixtures — audit reproduces expected.json', () => {
  beforeAll(() => {
    // Fail loudly rather than silently skipping: this suite is meaningless
    // without the emulator, and it is wired into `npm run test:rules`.
    assertEmulatorOnly();
  });

  for (const dataset of ['anomaly', 'clean'] as const) {
    it(`${dataset} dataset reproduces the recorded counts and data gate`, async () => {
      await seedDataset(dataset);

      const db = await getEmulatorDb();
      const data = await readAuditDataset(db);
      const report = runAllChecks(data);

      const exp = expected[dataset];

      // Per-check counts
      const actualCounts: Record<string, number> = {};
      for (const r of report.results) actualCounts[r.id] = r.count;
      expect(actualCounts).toEqual(exp.counts);

      // Totals and gate
      expect(report.totalFindings).toBe(exp.totalFindings);
      expect([...report.deployBlockers].sort()).toEqual([...exp.deployBlockers].sort());
      expect(report.canDeploy).toBe(exp.dataGate === 'PASS');

      // The runner's exit code is derived from canDeploy
      expect(report.canDeploy ? 0 : 1).toBe(exp.exitCode);
    }, EMULATOR_TIMEOUT_MS);
  }

  it('the clean dataset has no anomaly findings (A2 is informational only)', async () => {
    await seedDataset('clean');
    const db = await getEmulatorDb();
    const report = runAllChecks(await readAuditDataset(db));

    for (const r of report.results) {
      if (expected.clean.informationalOnly.includes(r.id)) continue;
      expect(r.count, `${r.id} (${r.title}) must be 0 on the clean dataset`).toBe(0);
    }
    expect(report.canDeploy).toBe(true);
  }, EMULATOR_TIMEOUT_MS);

  it('seeding clears previous data, so datasets do not bleed into each other', async () => {
    await seedDataset('anomaly');
    await seedDataset('clean');
    const db = await getEmulatorDb();
    const data = await readAuditDataset(db);
    // `bad_role` exists only in the anomaly dataset.
    expect(data.users.map((u: { id: string }) => u.id)).not.toContain('bad_role');
    expect(data.users.map((u: { id: string }) => u.id).sort()).toEqual(['a1', 'c1', 'c2', 'sa1']);
  }, EMULATOR_TIMEOUT_MS);

  it('leaves the emulator clean for other suites', async () => {
    await clearEmulator();
    const db = await getEmulatorDb();
    const data = await readAuditDataset(db);
    expect(data.users).toHaveLength(0);
  }, EMULATOR_TIMEOUT_MS);
});
