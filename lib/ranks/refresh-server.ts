import { db, FieldValue, Timestamp } from "@/lib/firebase-admin";
import { readMoneySettings } from "@/lib/money-settings-server";
import { requireActiveCallerInTxn, type Role } from "@/lib/server-guards";
import { isStepReached, rankFor, storedSteps, type RankStep } from "@/lib/ranks/config";
import { fyOf } from "@/lib/fy";
import { ChainSalesError, sumSubtrees } from "@/lib/admin-pool/chain-sales";
import { bandFor, isSpecialAdmin, storedSettings } from "@/lib/admin-pool/config";
import { boardName } from "@/lib/ranks/leaderboard";

/**
 * M6.3 A4 — the rank refresh: team counts at every depth, ranks, and unlocks.
 *
 * - **Lease:** `rankRefresh/state` `{ leaseUntil, lastRunAt, lastResult }`,
 *   taken in a transaction for 5 minutes and released at the end, so two runs
 *   never overlap. A run already going → `{ running: true }`.
 * - **Read:** every user (`sponsorId`, `roles`, `status`, `name`) and the ids of every
 *   `memberActivity` document (an active member: first order delivered, A1).
 *   More than `maxUsers` (20,000) → `TOO_MANY_USERS`, before any user is read.
 * - **Count:** the sponsor forest in memory. A user's `activeMembers` is the
 *   number of active members at **every** depth below them, not themselves.
 *   Suspended members count (Q1a). A sponsor cycle (corrupt data) fails the
 *   run with `SPONSOR_CYCLE`, naming a user in it; it never loops.
 * - **Ranks:** only `client` users get `teamStats/{uid}` `{ activeMembers,
 *   rankId, rankName, fy, chainSalesPaise, computedAt }`, written only where something changed,
 *   in batches of at most 400. A `teamStats` left on a user who is no longer a
 *   client is deleted.
 * - **Chain sales (M6.4 E4, plan §2.4.3):** the current financial year's
 *   `sellerYearTotals` summed over the same sponsor forest (`sumSubtrees`):
 *   a member's own delivered sales plus everyone's below them, at every depth.
 * - **The split and the boards (M6.4 E5, plan §2.5):** `directActiveMembers`
 *   (active members one level down, `countDirect`); `displayName` (first name
 *   and last initial, `boardName`); `listed` (status active); `boardRankId`
 *   (the rank, when listed); `specialAdmin` and `bandId` (decision 2 with this
 *   FY's chain sales, `moneySettings/adminPool`); `boardBandId` (the band, when
 *   listed and a Special admin). A suspension clears the two board ids at once
 *   (`PATCH /api/admin/users/[uid]`); the next run recomputes them.
 * - **Unlocks:** every step with `minMembers ≤ activeMembers` that a client has
 *   not unlocked yet — including steps added later (Q4) — is unlocked in its
 *   own small transaction: `rankUnlocks/{uid}_{stepId}` and
 *   `rankRewards/{uid}_{stepId}` (`pending`), each with a snapshot of the step
 *   (SI-22). Existing unlocks and rewards are never touched.
 */

export const LEASE_MS = 5 * 60 * 1000;
export const STALE_AFTER_MS = 6 * 60 * 60 * 1000;
export const MAX_USERS = 20_000;
const BATCH_LIMIT = 400;

/** `rankRefresh/state`: the lease and the last run. */
const stateRef = () => db.collection("rankRefresh").doc("state");

export type RankRefreshErrorCode = "TOO_MANY_USERS" | "SPONSOR_CYCLE";

export class RankRefreshError extends Error {
  constructor(readonly code: RankRefreshErrorCode, message: string, readonly status: number) {
    super(message);
    this.name = "RankRefreshError";
  }
}

export interface RefreshResult {
  users: number;
  changedStats: number;
  newUnlocks: number;
  durationMs: number;
}

export type RefreshOutcome = ({ running: false } & RefreshResult) | { running: true };

export interface RefreshState {
  running: boolean;
  lastRunAt: Date | null;
  lastResult: RefreshResult | null;
}

const toDate = (v: unknown): Date | null =>
  v && typeof (v as { toDate?: () => Date }).toDate === "function" ? (v as { toDate: () => Date }).toDate() : null;

/** The refresh state for the pages: when it last ran, and whether one is running now. */
export async function readRefreshState(now = Date.now()): Promise<RefreshState> {
  const snap = await stateRef().get();
  const data = snap.exists ? (snap.data() ?? {}) : {};
  const leaseUntil = toDate(data.leaseUntil);
  return {
    running: leaseUntil !== null && leaseUntil.getTime() > now,
    lastRunAt: toDate(data.lastRunAt),
    lastResult: (data.lastResult as RefreshResult | undefined) ?? null,
  };
}

/** True when the last run is older than 6 hours (or there never was one) and none is running. */
export function isStale(state: RefreshState, now = Date.now()): boolean {
  if (state.running) return false;
  return state.lastRunAt === null || now - state.lastRunAt.getTime() > STALE_AFTER_MS;
}

/**
 * Active members at every depth below each user. Pure.
 *
 * `users`: id → sponsorId (null, or an id that may not exist: then the user is
 * a root). Throws `SPONSOR_CYCLE` on a cycle, naming one user in it.
 */
export function countTeams(users: ReadonlyMap<string, string | null>, active: ReadonlySet<string>): Map<string, number> {
  const parentOf = (uid: string): string | null => {
    const p = users.get(uid) ?? null;
    return p !== null && p !== uid && users.has(p) ? p : p === uid ? uid : null;
  };

  // Depth of each user from its root, following sponsors iteratively. A walk
  // that meets a user already on the current walk is a cycle.
  const depth = new Map<string, number>();
  for (const start of users.keys()) {
    if (depth.has(start)) continue;
    const path: string[] = [];
    const onPath = new Set<string>();
    let cur: string | null = start;
    while (cur !== null && !depth.has(cur)) {
      if (onPath.has(cur)) {
        throw new RankRefreshError(
          "SPONSOR_CYCLE",
          `The sponsor chain loops back on itself at user ${cur}. Fix the sponsors before ranks can be counted.`,
          500
        );
      }
      onPath.add(cur);
      path.push(cur);
      const p = parentOf(cur);
      cur = p === cur ? cur : p; // a self-sponsor is a cycle of one, caught on the next pass
    }
    let d = cur === null ? -1 : (depth.get(cur) ?? -1);
    for (let i = path.length - 1; i >= 0; i--) {
      d += 1;
      depth.set(path[i], d);
    }
  }

  // Deepest first: each user adds itself (if active) and its own count to its sponsor.
  const counts = new Map<string, number>([...users.keys()].map((u) => [u, 0]));
  const order = [...users.keys()].sort((a, b) => (depth.get(b) ?? 0) - (depth.get(a) ?? 0));
  for (const uid of order) {
    const p = parentOf(uid);
    if (p === null || p === uid) continue;
    counts.set(p, (counts.get(p) ?? 0) + (counts.get(uid) ?? 0) + (active.has(uid) ? 1 : 0));
  }
  return counts;
}

/**
 * Active members exactly one level below each user (M6.4 E5, decision 7). Pure.
 * Same sponsor rules as `countTeams`: a missing sponsor is a root, a
 * self-sponsor counts for nobody. Suspended members count, as in `countTeams`.
 */
export function countDirect(users: ReadonlyMap<string, string | null>, active: ReadonlySet<string>): Map<string, number> {
  const counts = new Map<string, number>([...users.keys()].map((u) => [u, 0]));
  for (const [uid, sponsor] of users) {
    if (sponsor === null || sponsor === uid || !users.has(sponsor) || !active.has(uid)) continue;
    counts.set(sponsor, (counts.get(sponsor) ?? 0) + 1);
  }
  return counts;
}

/** v0.5.3 fix 7: the person asking for the run, re-read in the lease transaction (SI-7). */
export interface RefreshCaller {
  uid: string;
  roles: readonly Role[];
}

async function takeLease(now: number, caller?: RefreshCaller): Promise<string | null> {
  const leaseId = `${now}_${Math.random().toString(36).slice(2, 10)}`;
  return db.runTransaction(async (t) => {
    // v0.5.3 fix 7 (SI-7): a caller suspended or demoted before the lease is
    // taken is refused here, and no lease is taken.
    if (caller) await requireActiveCallerInTxn(t, caller.uid, { roles: caller.roles });
    const snap = await t.get(stateRef());
    const leaseUntil = toDate(snap.exists ? snap.data()?.leaseUntil : null);
    if (leaseUntil && leaseUntil.getTime() > now) return null;
    t.set(stateRef(), { leaseUntil: Timestamp.fromMillis(now + LEASE_MS), leaseId }, { merge: true });
    return leaseId;
  });
}

async function releaseLease(leaseId: string, done: { result: RefreshResult } | { error: string }) {
  await db.runTransaction(async (t) => {
    const snap = await t.get(stateRef());
    if (snap.exists && snap.data()?.leaseId !== leaseId) return; // someone else's lease now
    t.set(
      stateRef(),
      "result" in done
        ? { leaseUntil: null, leaseId: null, lastRunAt: FieldValue.serverTimestamp(), lastResult: done.result, lastError: null }
        : { leaseUntil: null, leaseId: null, lastError: done.error, lastErrorAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  });
}

/**
 * Runs the refresh under the lease. See the module comment. With `caller`
 * (Update now), the caller is re-read first inside the lease transaction; the
 * automatic refresh from `/api/me/rank` passes none.
 */
export async function refreshRanks(
  opts: { maxUsers?: number; now?: number; caller?: RefreshCaller } = {}
): Promise<RefreshOutcome> {
  const maxUsers = opts.maxUsers ?? MAX_USERS;
  const started = opts.now ?? Date.now();
  const leaseId = await takeLease(started, opts.caller);
  if (!leaseId) return { running: true };

  try {
    const result = await runRefresh(maxUsers, started);
    await releaseLease(leaseId, { result });
    return { running: false, ...result };
  } catch (error: unknown) {
    await releaseLease(leaseId, { error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}

async function runRefresh(maxUsers: number, started: number): Promise<RefreshResult> {
  const usersCol = db.collection("users");
  const total = (await usersCol.count().get()).data().count;
  if (total > maxUsers) {
    throw new RankRefreshError(
      "TOO_MANY_USERS",
      `There are ${total.toLocaleString("en-IN")} users, more than the ${maxUsers.toLocaleString("en-IN")} the rank refresh counts in one go. This needs the incremental counting planned for launch (M7).`,
      422
    );
  }

  const fy = fyOf(started);
  let chainsSnap: FirebaseFirestore.QuerySnapshot | null = null;
  try {
    chainsSnap = await db.collection("chainCompletions").select("sponsorId").get();
  } catch {
    chainsSnap = null;
  }
  const completedChains = new Map<string, number>();
  if (chainsSnap) {
    for (const doc of chainsSnap.docs) {
      const sId = doc.data()?.sponsorId;
      if (typeof sId === "string") {
        completedChains.set(sId, (completedChains.get(sId) ?? 0) + 1);
      }
    }
  }

  const [usersSnap, activitySnap, statsSnap, unlocksSnap, settings, yearTotalsSnap, poolData] = await Promise.all([
    usersCol.select("sponsorId", "roles", "status", "name").get(),
    db.collection("memberActivity").select().get(),
    db.collection("teamStats").get(),
    db.collection("rankUnlocks").select().get(),
    readMoneySettings("ranks"),
    db.collection("sellerYearTotals").where("fy", "==", fy).select("sellerId", "deliveredSalesPaise").get(),
    readMoneySettings("adminPool"),
  ]);
  const steps = storedSteps(settings);
  const pool = storedSettings(poolData);

  const sponsors = new Map<string, string | null>();
  const clients = new Set<string>();
  const profiles = new Map<string, { roles: unknown; status: unknown; name: unknown }>();
  for (const doc of usersSnap.docs) {
    const data = doc.data();
    sponsors.set(doc.id, typeof data.sponsorId === "string" && data.sponsorId.length > 0 ? data.sponsorId : null);
    profiles.set(doc.id, { roles: data.roles, status: data.status, name: data.name });
    if (Array.isArray(data.roles) && data.roles.includes("client")) clients.add(doc.id);
  }
  const active = new Set(activitySnap.docs.map((d) => d.id));
  const counts = countTeams(sponsors, active);
  const direct = countDirect(sponsors, active);
  const own = new Map<string, number>();
  for (const doc of yearTotalsSnap.docs) {
    const data = doc.data();
    if (typeof data.sellerId === "string" && Number.isSafeInteger(data.deliveredSalesPaise) && data.deliveredSalesPaise >= 0) {
      own.set(data.sellerId, (own.get(data.sellerId) ?? 0) + (data.deliveredSalesPaise as number));
    }
  }
  let chainSales: Map<string, number>;
  try {
    chainSales = sumSubtrees(sponsors, own);
  } catch (error: unknown) {
    if (error instanceof ChainSalesError) throw new RankRefreshError("SPONSOR_CYCLE", error.message, 500);
    throw error;
  }

  // teamStats: only where something changed.
  const existing = new Map(statsSnap.docs.map((d) => [d.id, d.data()]));
  type StatWrite = { uid: string; data: Record<string, unknown> | null };
  const statWrites: StatWrite[] = [];
  for (const uid of clients) {
    const activeMembers = counts.get(uid) ?? 0;
    const chainSalesPaise = chainSales.get(uid) ?? 0;
    const completedChainsCount = completedChains.get(uid) ?? 0;
    const stats = { activeMembers, chainSalesPaise, completedChainsCount };
    const rank = rankFor(stats, steps);
    const profile = profiles.get(uid);
    const listed = profile?.status === "active";
    const specialAdmin = isSpecialAdmin(uid, profile, chainSalesPaise, pool).eligible;
    const bandId = specialAdmin ? bandFor(chainSalesPaise, pool.bands).id : null;
    const next: Record<string, unknown> = {
      activeMembers,
      directActiveMembers: direct.get(uid) ?? 0,
      rankId: rank?.id ?? null,
      rankName: rank?.name ?? null,
      fy,
      chainSalesPaise,
      completedChainsCount,
      displayName: boardName(profile?.name),
      listed,
      boardRankId: listed ? (rank?.id ?? null) : null,
      specialAdmin,
      bandId,
      boardBandId: listed && specialAdmin ? bandId : null,
    };
    const prev = existing.get(uid);
    if (!prev || Object.keys(next).some((k) => prev[k] !== next[k])) {
      statWrites.push({ uid, data: next });
    }
  }
  for (const uid of existing.keys()) {
    if (!clients.has(uid)) statWrites.push({ uid, data: null });
  }
  for (let i = 0; i < statWrites.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const w of statWrites.slice(i, i + BATCH_LIMIT)) {
      const ref = db.collection("teamStats").doc(w.uid);
      if (w.data) batch.set(ref, { ...w.data, computedAt: FieldValue.serverTimestamp() });
      else batch.delete(ref);
    }
    await batch.commit();
  }

  // Unlocks: each missing one in its own small transaction.
  const unlocked = new Set(unlocksSnap.docs.map((d) => d.id));
  let newUnlocks = 0;
  for (const uid of clients) {
    const activeMembers = counts.get(uid) ?? 0;
    const memberSales = chainSales.get(uid) ?? 0;
    const memberChains = completedChains.get(uid) ?? 0;
    const memberStats = { activeMembers, chainSalesPaise: memberSales, completedChainsCount: memberChains };

    for (const step of steps) {
      if (!isStepReached(step, memberStats)) continue; // Enforces AND condition (members + sales + chains)
      const id = `${uid}_${step.id}`;
      if (unlocked.has(id)) continue;
      if (await createUnlock(uid, step, activeMembers, memberSales, memberChains)) newUnlocks += 1;
    }
  }

  return { users: usersSnap.size, changedStats: statWrites.length, newUnlocks, durationMs: Date.now() - started };
}

/** The step as it is now, kept on the unlock and the reward forever (SI-22). */
function snapshotOf(step: RankStep) {
  return {
    name: step.name,
    minMembers: step.minMembers,
    ...(step.minSalesPaise ? { minSalesPaise: step.minSalesPaise } : {}),
    ...(step.minChains ? { minChains: step.minChains } : {}),
    reward: { ...step.reward },
  };
}

async function createUnlock(
  uid: string,
  step: RankStep,
  activeMembers: number,
  chainSalesPaise = 0,
  completedChainsCount = 0
): Promise<boolean> {
  const id = `${uid}_${step.id}`;
  const unlockRef = db.collection("rankUnlocks").doc(id);
  const rewardRef = db.collection("rankRewards").doc(id);
  return db.runTransaction(async (t) => {
    if ((await t.get(unlockRef)).exists) return false;
    const snapshot = snapshotOf(step);
    t.set(unlockRef, {
      uid,
      stepId: step.id,
      snapshot,
      activeMembersAtUnlock: activeMembers,
      chainSalesPaiseAtUnlock: chainSalesPaise,
      completedChainsAtUnlock: completedChainsCount,
      unlockedAt: FieldValue.serverTimestamp(),
    });
    t.set(rewardRef, {
      uid,
      stepId: step.id,
      snapshot,
      status: "pending",
      unlockedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
}
