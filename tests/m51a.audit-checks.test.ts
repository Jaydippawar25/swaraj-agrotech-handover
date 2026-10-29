import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as checks from '../scripts/audit/m51a-checks.mjs';

/**
 * One fixture containing every anomaly in plan §9.2, plus a clean dataset.
 * Each check must find exactly the planted records and nothing else.
 */

/** The finding fields these tests read. The checks live in a .mjs module and return plain objects. */
type Finding = { uid?: string; token?: string; orderId?: string; reason?: string; liveEscalationVector?: boolean };

const FUTURE = Date.UTC(2030, 0, 1);
const PAST = Date.UTC(2020, 0, 1);
const NOW = Date.UTC(2026, 8, 23);

const validCommissionConfig = {
  overallPercentage: 10,
  distributions: {
    length1: [100],
    length2: [60, 40],
    length3: [50, 30, 20],
    length4: [40, 30, 20, 10],
    length5: [40, 25, 15, 12, 8],
  },
};

/** A dataset with no anomalies at all. */
function cleanData() {
  return {
    users: [
      { id: 'sa1', roles: ['superadmin'], status: 'active', sponsorId: null, createdBy: 'seed', sponsorInviteToken: 'tok_sa1' },
      { id: 'c1', roles: ['client'], status: 'active', sponsorId: null, createdBy: 'sa1', sponsorInviteToken: 'tok_c1' },
      { id: 'c2', roles: ['client'], status: 'active', sponsorId: 'c1', createdBy: 'c1', sponsorInviteToken: 'tok_c2' },
      { id: 'a1', roles: ['admin'], status: 'suspended', sponsorId: null, createdBy: 'sa1', sponsorInviteToken: 'tok_a1' },
    ],
    invites: [
      { id: 'tok_sa1', role: 'client', status: 'consumed', createdBy: 'seed', sponsorId: null, expiresAt: FUTURE },
      { id: 'tok_c1', role: 'client', status: 'consumed', createdBy: 'sa1', sponsorId: null, expiresAt: FUTURE },
      { id: 'tok_c2', role: 'client', status: 'consumed', createdBy: 'c1', sponsorId: 'c1', expiresAt: FUTURE },
      { id: 'tok_a1', role: 'admin', status: 'consumed', createdBy: 'sa1', sponsorId: null, expiresAt: FUTURE },
    ],
    orders: [
      { id: 'o_ok', status: 'paid', amountPaise: 10000, commissionSnapshot: validCommissionConfig },
    ],
    commissions: [
      { id: 'comm_o_ok_c2', orderId: 'o_ok', recipientId: 'c2', amountPaise: 600, commissionPoolPaise: 1000, status: 'pending' },
      { id: 'comm_o_ok_c1', orderId: 'o_ok', recipientId: 'c1', amountPaise: 400, commissionPoolPaise: 1000, status: 'pending' },
    ],
    productListings: [{ id: 'p1_c2', sellerId: 'c2', active: true }],
    settings: { commission: validCommissionConfig },
    now: NOW,
  };
}

/** A dataset with exactly one instance of each planted anomaly. */
function dirtyData() {
  return {
    users: [
      // clean baseline
      { id: 'sa1', roles: ['superadmin'], status: 'active', sponsorId: null, createdBy: 'seed', sponsorInviteToken: 'tok_sa1' },
      { id: 'c1', roles: ['client'], status: 'active', sponsorId: null, createdBy: 'sa1', sponsorInviteToken: 'tok_c1' },

      // A1: unknown role
      { id: 'bad_role', roles: ['clietn'], status: 'active', sponsorId: null },
      // A1: duplicate roles
      { id: 'dupe_role', roles: ['client', 'client'], status: 'active', sponsorId: null },
      // A1: empty roles
      { id: 'empty_role', roles: [], status: 'active', sponsorId: null },
      // A1: roles missing entirely
      { id: 'no_role', status: 'active', sponsorId: null },

      // A2 + A10: superadmin created from a superadmin invite (the I-01 exploit)
      { id: 'evil_sa', roles: ['superadmin'], status: 'active', sponsorId: null, createdBy: 'a1', sponsorInviteToken: 'tok_evil' },

      // A3: status missing  /  A3: unknown status
      { id: 'no_status', roles: ['client'], sponsorId: null },
      { id: 'weird_status', roles: ['client'], status: 'banned', sponsorId: null },

      // A4: sponsor does not exist
      { id: 'dangling', roles: ['client'], status: 'active', sponsorId: 'ghost_user' },

      // A5: self sponsor
      { id: 'selfie', roles: ['client'], status: 'active', sponsorId: 'selfie' },

      // A6: sponsor is a plain admin
      { id: 'sponsored_by_admin', roles: ['client'], status: 'active', sponsorId: 'a1' },
      { id: 'a1', roles: ['admin'], status: 'active', sponsorId: null },

      // A7: two-node cycle
      { id: 'cyc_a', roles: ['client'], status: 'active', sponsorId: 'cyc_b' },
      { id: 'cyc_b', roles: ['client'], status: 'active', sponsorId: 'cyc_a' },

      // A8: sponsor differs from the invite + has updatedAt
      { id: 'edited', roles: ['client'], status: 'active', sponsorId: 'c1', sponsorInviteToken: 'tok_edited', updatedAt: 12345 },

      // A14: client role removed but still sponsors someone and has a listing
      { id: 'ex_client', roles: ['admin'], status: 'active', sponsorId: null },
      { id: 'downline_of_ex', roles: ['client'], status: 'active', sponsorId: 'ex_client' },
    ],
    invites: [
      { id: 'tok_sa1', role: 'client', status: 'consumed', createdBy: 'seed', sponsorId: null, expiresAt: FUTURE },
      { id: 'tok_c1', role: 'client', status: 'consumed', createdBy: 'sa1', sponsorId: null, expiresAt: FUTURE },

      // A9 + A10: the consumed superadmin invite
      { id: 'tok_evil', role: 'superadmin', status: 'consumed', createdBy: 'a1', sponsorId: null, expiresAt: FUTURE },
      // A9: LIVE escalation vector — pending and unexpired
      { id: 'tok_live', role: 'superadmin', status: 'pending', createdBy: 'a1', sponsorId: null, expiresAt: FUTURE },
      // A9: junk role, pending but EXPIRED -> anomaly, not a live vector
      { id: 'tok_expired', role: 'junk', status: 'pending', createdBy: 'a1', sponsorId: null, expiresAt: PAST },
      // A9: admin invite created by a non-superadmin
      { id: 'tok_admin_by_admin', role: 'admin', status: 'pending', createdBy: 'a1', sponsorId: null, expiresAt: FUTURE },
      // A8 source: invite says sponsor is sa1, user says c1
      { id: 'tok_edited', role: 'client', status: 'consumed', createdBy: 'sa1', sponsorId: 'sa1', expiresAt: FUTURE },
    ],
    orders: [
      // A11: pool 1000 but commissions only sum to 600 (cycle collapsed a duplicate)
      { id: 'o_short', status: 'paid', amountPaise: 10000, commissionSnapshot: validCommissionConfig },
      // A13: paid, no commissions, no snapshot
      { id: 'o_naked', status: 'paid', amountPaise: 5000 },
      // not paid -> ignored by A11 and A13
      { id: 'o_pending', status: 'pending', amountPaise: 5000 },
    ],
    commissions: [
      { id: 'comm_o_short_x', orderId: 'o_short', recipientId: 'cyc_a', amountPaise: 600, commissionPoolPaise: 1000, status: 'pending' },
    ],
    productListings: [{ id: 'p1_ex_client', sellerId: 'ex_client', active: true }],
    settings: { commission: undefined }, // A12
    now: NOW,
  };
}

const uids = (r: { findings: Finding[] }) => r.findings.map((f: Finding) => f.uid).sort();

describe('M5.1a audit checks — clean dataset produces zero findings', () => {
  const report = checks.runAllChecks(cleanData());

  it('reports no findings for any check except A2 (which lists legitimate superadmins)', () => {
    for (const r of report.results) {
      if (r.id === 'A2') continue; // A2 is informational: it lists every superadmin
      expect(r.count, `${r.id} (${r.title}) should be empty`).toBe(0);
    }
  });

  it('A2 lists the single legitimate superadmin and does not flag its invite', () => {
    const a2 = report.results.find((r: { id: string }) => r.id === 'A2')!;
    expect(a2.count).toBe(1);
    expect(a2.findings[0].uid).toBe('sa1');
    expect(a2.findings[0].suspiciousInviteRole).toBe(false);
  });

  it('reports no deploy blockers and allows deploy', () => {
    expect(report.deployBlockers).toEqual([]);
    expect(report.canDeploy).toBe(true);
  });
});

describe('M5.1a audit checks — each anomaly is found exactly once', () => {
  const data = dirtyData();

  it('A1 finds exactly the four invalid-role users', () => {
    const r = checks.checkA1InvalidRoles(data);
    expect(uids(r)).toEqual(['bad_role', 'dupe_role', 'empty_role', 'no_role']);
  });

  it('A2 lists both superadmins and flags the one born from a superadmin invite', () => {
    const r = checks.checkA2Superadmins(data);
    expect(uids(r)).toEqual(['evil_sa', 'sa1']);
    const evil = r.findings.find((f: Finding) => f.uid === 'evil_sa');
    expect(evil.inviteRole).toBe('superadmin');
    expect(evil.suspiciousInviteRole).toBe(true);
  });

  it('A3 finds missing and unknown status, and is a deploy blocker', () => {
    const r = checks.checkA3InvalidStatus(data);
    expect(uids(r)).toEqual(['no_status', 'weird_status']);
    expect(r.deployBlocker).toBe(true);
  });

  it('A4 finds only the dangling sponsor', () => {
    const r = checks.checkA4MissingSponsor(data);
    expect(uids(r)).toEqual(['dangling']);
  });

  it('A5 finds only the self-sponsor', () => {
    const r = checks.checkA5SelfSponsor(data);
    expect(uids(r)).toEqual(['selfie']);
  });

  it('A6 finds users sponsored by a non-client', () => {
    const r = checks.checkA6SponsorNotClient(data);
    expect(uids(r)).toEqual(['downline_of_ex', 'sponsored_by_admin']);
  });

  it('A7 finds the two-node cycle exactly once', () => {
    const r = checks.checkA7SponsorCycles(data);
    expect(r.count).toBe(1);
    expect([...r.findings[0].members].sort()).toEqual(['cyc_a', 'cyc_b']);
    expect(r.findings[0].length).toBe(2);
  });

  it('A7 leaves self-loops to A5 rather than double-reporting them', () => {
    const r = checks.checkA7SponsorCycles({
      users: [{ id: 'selfie', roles: ['client'], status: 'active', sponsorId: 'selfie' }],
    });
    expect(r.count).toBe(0);
    expect(checks.checkA5SelfSponsor({
      users: [{ id: 'selfie', roles: ['client'], status: 'active', sponsorId: 'selfie' }],
    }).count).toBe(1);
  });

  it('A7 finds a longer cycle and reports all its members', () => {
    const r = checks.checkA7SponsorCycles({
      users: [
        { id: 'x', roles: ['client'], status: 'active', sponsorId: 'y' },
        { id: 'y', roles: ['client'], status: 'active', sponsorId: 'z' },
        { id: 'z', roles: ['client'], status: 'active', sponsorId: 'w' },
        { id: 'w', roles: ['client'], status: 'active', sponsorId: 'x' },
      ],
    });
    expect(r.count).toBe(1);
    expect([...r.findings[0].members].sort()).toEqual(['w', 'x', 'y', 'z']);
  });

  it('A7 does not flag an acyclic chain', () => {
    const r = checks.checkA7SponsorCycles({
      users: [
        { id: 'a', sponsorId: 'b' },
        { id: 'b', sponsorId: 'c' },
        { id: 'c', sponsorId: null },
      ],
    });
    expect(r.count).toBe(0);
  });

  it('A8 finds the user whose sponsor drifted from the invite', () => {
    const r = checks.checkA8EditedUsers(data);
    expect(uids(r)).toEqual(['edited']);
    expect(r.findings[0].reasons.length).toBe(2); // sponsor drift + updatedAt
  });

  it('A9 finds every bad invite and flags only the live escalation vector', () => {
    const r = checks.checkA9BadInvites(data);
    const tokens = r.findings.map((f: Finding) => f.token).sort();
    expect(tokens).toEqual(['tok_admin_by_admin', 'tok_evil', 'tok_expired', 'tok_live']);

    const live = r.findings.filter((f: Finding) => f.liveEscalationVector).map((f: Finding) => f.token);
    expect(live).toEqual(['tok_live']);
    expect(r.deployBlocker).toBe(true);
  });

  it('A9 does not treat an expired superadmin invite as live', () => {
    const r = checks.checkA9BadInvites(data);
    const expired = r.findings.find((f: Finding) => f.token === 'tok_expired');
    expect(expired.liveEscalationVector).toBe(false);
  });

  it('A10 finds the user created from the superadmin invite, and blocks deploy', () => {
    const r = checks.checkA10EscalatedUsers(data);
    expect(uids(r)).toEqual(['evil_sa']);
    expect(r.findings[0].inviteRole).toBe('superadmin');
    expect(r.deployBlocker).toBe(true);
  });

  it('A11 finds the under-distributed pool and reports the shortfall', () => {
    const r = checks.checkA11CommissionConservation(data);
    expect(r.count).toBe(1);
    expect(r.findings[0].orderId).toBe('o_short');
    expect(r.findings[0].shortfallPaise).toBe(400);
  });

  it('A11 ignores orders that are not paid', () => {
    const r = checks.checkA11CommissionConservation(data);
    expect(r.findings.map((f: Finding) => f.orderId)).not.toContain('o_pending');
  });

  it('A12 reports the missing commission config as a deploy blocker', () => {
    const r = checks.checkA12CommissionConfig(data);
    expect(r.count).toBeGreaterThan(0);
    expect(r.deployBlocker).toBe(true);
    expect(r.findings[0].reason).toContain('does not exist');
  });

  it('A12 rejects a config whose distribution does not total 100', () => {
    const r = checks.checkA12CommissionConfig({
      settings: {
        commission: {
          overallPercentage: 10,
          distributions: { ...validCommissionConfig.distributions, length2: [60, 30] },
        },
      },
    });
    expect(r.findings.some((f: Finding) => f.reason!.includes('length2'))).toBe(true);
  });

  it('A12 rejects a config with a wrong-length distribution', () => {
    const r = checks.checkA12CommissionConfig({
      settings: {
        commission: {
          overallPercentage: 10,
          distributions: { ...validCommissionConfig.distributions, length3: [50, 50] },
        },
      },
    });
    expect(r.findings.some((f: Finding) => f.reason!.includes('length3'))).toBe(true);
  });

  it('A12 accepts a valid config', () => {
    const r = checks.checkA12CommissionConfig({ settings: { commission: validCommissionConfig } });
    expect(r.count).toBe(0);
    expect(r.deployBlocker).toBe(false);
  });

  it('A13 finds the paid order with no commissions or snapshot', () => {
    const r = checks.checkA13OrdersMissingCommissions(data);
    expect(r.findings.map((f: Finding) => f.orderId)).toEqual(['o_naked']);
    expect(r.findings[0].reasons).toContain('no commission records');
    expect(r.findings[0].reasons).toContain('no commissionSnapshot');
  });

  it('A14 finds every non-client that still sponsors or still lists', () => {
    const r = checks.checkA14ClientRemovedWithDependents(data);
    // a1 (plain admin) sponsors `sponsored_by_admin`; ex_client sponsors and lists.
    expect(uids(r)).toEqual(['a1', 'ex_client']);
    const ex = r.findings.find((f: Finding) => f.uid === 'ex_client');
    expect(ex.downlineCount).toBe(1);
    expect(ex.activeListingCount).toBe(1);
  });

  it('A14 ignores a non-client with no downline and no listings', () => {
    const r = checks.checkA14ClientRemovedWithDependents({
      users: [{ id: 'lonely_admin', roles: ['admin'], status: 'active', sponsorId: null }],
      productListings: [],
    });
    expect(r.count).toBe(0);
  });

  it('runAllChecks blocks deploy and names every blocking check', () => {
    const report = checks.runAllChecks(data);
    expect(report.canDeploy).toBe(false);
    expect(report.deployBlockers.sort()).toEqual(['A10', 'A12', 'A3', 'A9'].sort());
  });
});

describe('M5.1a audit module is side-effect free', () => {
  it('exports only functions and plain constants', () => {
    for (const [name, value] of Object.entries(checks)) {
      const kind = typeof value;
      expect(
        kind === 'function' || kind === 'object' || kind === 'string',
        `export ${name} should be a function or plain data, got ${kind}`
      ).toBe(true);
    }
  });

  it('does not mutate the dataset it is given', () => {
    const data = dirtyData();
    const before = JSON.stringify(data);
    checks.runAllChecks(data);
    expect(JSON.stringify(data)).toBe(before);
  });

  it('renders markdown without throwing and marks the deploy gate', () => {
    const md = checks.renderMarkdown(checks.runAllChecks(dirtyData()), {
      generatedAt: '2026-09-23T00:00:00.000Z',
      projectId: 'demo-swaraj-agrotech',
    });
    expect(md).toContain('DEPLOY BLOCKED');
    expect(md).toContain('Proposed repairs (NOT executed)');
  });

  it('handles a completely empty dataset', () => {
    const report = checks.runAllChecks({});
    expect(report.totalFindings).toBeGreaterThanOrEqual(0);
    // Only A12 fires on an empty dataset (no commission config at all).
    expect(report.deployBlockers).toEqual(['A12']);
  });
});

/**
 * R3 — runner guard. Until M7 the audit runner must refuse any invocation that
 * is not explicitly against the Firestore emulator, and it must never consult a
 * production credential. See plan §0A / §14 R1.
 */
describe('M5.1a audit runner — emulator-only guard (R1/R3)', () => {
  const RUNNER = resolve(__dirname, '../scripts/audit/m51a-live-audit.mjs');
  const REPO = resolve(__dirname, '..');
  const M7_FRAGMENT = 'Production/cloud audits are an M7 task';

  /** Runs the runner with a controlled environment and captures its result. */
  const runRunner = (args: string[], env: Record<string, string | undefined>) => {
    // Start from the real environment (NODE_ENV is required by this project's
    // ProcessEnv typing), then apply overrides, deleting any set to undefined.
    const childEnv = { ...process.env, ...env };
    for (const [k, v] of Object.entries(env)) {
      if (v === undefined) delete childEnv[k];
    }
    const r = spawnSync(process.execPath, [RUNNER, ...args], {
      cwd: REPO,
      env: childEnv,
      encoding: 'utf8',
    });
    return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
  };

  it('1. refuses to run without --emulator, even when the emulator host is set', () => {
    const { status, out } = runRunner([], { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' });
    expect(status).not.toBe(0);
    expect(out).toContain('ABORTED');
    expect(out).toContain('--emulator is required');
    expect(out).toContain(M7_FRAGMENT);
  });

  it('2. refuses to run with --emulator when FIRESTORE_EMULATOR_HOST is unset', () => {
    const { status, out } = runRunner(['--emulator'], { FIRESTORE_EMULATOR_HOST: undefined });
    expect(status).not.toBe(0);
    expect(out).toContain('ABORTED');
    expect(out).toContain(M7_FRAGMENT);
  });

  it('3. refuses a cloud-style invocation carrying a credential path', () => {
    // The shape an M7 production run would take. It must be refused in M1-M6,
    // and the credential must never be read.
    const { status, out } = runRunner(['--confirm-project=swaraj-agrotech'], {
      FIRESTORE_EMULATOR_HOST: undefined,
      GOOGLE_APPLICATION_CREDENTIALS: '/nonexistent/viewer-key.json',
    });
    expect(status).not.toBe(0);
    expect(out).toContain(M7_FRAGMENT);
  });

  it('4. the runner contains no production credential path at all', () => {
    const src = readFileSync(RUNNER, 'utf8');
    // Only the boundary comment may mention the credential env var; there must be
    // no code reading it and no credential-based initializeApp.
    expect(src).not.toMatch(/process\.env\.GOOGLE_APPLICATION_CREDENTIALS/);
    expect(src).not.toMatch(/applicationDefault\s*\(/);
    expect(src).not.toMatch(/cert\s*\(/);
  });

  it('5. console wording is the Data gate, not a Deploy gate', () => {
    const src = readFileSync(RUNNER, 'utf8');
    expect(src).toContain('Data gate');
    expect(src).not.toContain('Deploy gate');
  });
});
