import { db } from "@/lib/firebase-admin";
import { requireActiveCallerInTxn } from "@/lib/server-guards";
import { MONEY_SETTINGS, readMoneySettings, writeMoneySettings } from "@/lib/money-settings-server";
import { fyOf } from "@/lib/fy";
import {
  MAX_RECIPIENTS,
  REASON_MAX,
  bandFor,
  isSpecialAdmin,
  nextBand,
  progressToNext,
  storedSettings,
  validateBands,
  validateSettings,
  type Band,
  type BandId,
  type ManualAction,
  type PoolSettings,
} from "@/lib/admin-pool/config";

/**
 * M6.4 E4 — the Special admins and the pool's settings on the server (plan
 * §1B decision 2, §2.4.1–§2.4.2; SI-25). Was the settings half of
 * `runs-server.ts` (M6.3 Part B).
 *
 * - Settings live in the server-only `moneySettings/adminPool`, written
 *   through `writeMoneySettings` (logged; a hand-list removal carries its
 *   reason): the pool's share, the threshold, the five bands, the hand list.
 * - Special admins are computed, never stored: users whose roles contain
 *   `admin`, kept by `isSpecialAdmin` with their chain sales for the current
 *   financial year, read from `teamStats` (written by the rank refresh). A
 *   `teamStats` from another FY (the hours after 1 April before the next
 *   refresh) reads as ₹0 (plan §2.4.3).
 */

export type PoolErrorCode =
  | "FY_NOT_COMPLETED"
  | "ALREADY_APPROVED"
  | "ALREADY_CLOSED"
  | "NOT_FOUND"
  | "STALE_PREVIEW"
  | "NO_SPECIAL_ADMINS"
  | "POOL_TOO_SMALL"
  | "TOO_MANY_SPECIAL_ADMINS"
  | "TOO_MANY_USERS"
  | "SPONSOR_CYCLE"
  | "INVALID_SETTINGS"
  | "INVALID_REASON"
  | "ALREADY_LISTED"
  | "NOT_LISTED"
  | "USER_NOT_FOUND";

const STATUS: Record<PoolErrorCode, number> = {
  FY_NOT_COMPLETED: 400,
  ALREADY_APPROVED: 409,
  ALREADY_CLOSED: 409,
  NOT_FOUND: 404,
  STALE_PREVIEW: 409,
  NO_SPECIAL_ADMINS: 400,
  POOL_TOO_SMALL: 400,
  TOO_MANY_SPECIAL_ADMINS: 422,
  TOO_MANY_USERS: 422,
  SPONSOR_CYCLE: 500,
  INVALID_SETTINGS: 400,
  INVALID_REASON: 400,
  ALREADY_LISTED: 409,
  NOT_LISTED: 404,
  USER_NOT_FOUND: 404,
};

export class PoolError extends Error {
  readonly status: number;
  constructor(readonly code: PoolErrorCode, message: string, readonly fieldErrors?: Record<string, string>) {
    super(message);
    this.name = "PoolError";
    this.status = STATUS[code];
  }
}

export const settingsRef = () => db.collection(MONEY_SETTINGS).doc("adminPool");

export async function readPoolSettings(): Promise<PoolSettings> {
  return storedSettings(await readMoneySettings("adminPool"));
}

type Txn = FirebaseFirestore.Transaction;

/** The stored settings, read in the caller's transaction. */
export async function settingsInTxn(t: Txn): Promise<PoolSettings> {
  const snap = await t.get(settingsRef());
  const data = snap.exists ? { ...snap.data() } : null;
  if (data) {
    delete data.updatedAt;
    delete data.updatedBy;
  }
  return storedSettings(data);
}

export function cleanReason(reason: unknown): string {
  const r = typeof reason === "string" ? reason.trim() : "";
  if (r.length < 1 || r.length > REASON_MAX) {
    throw new PoolError("INVALID_REASON", `Give a reason of 1 to ${REASON_MAX} characters.`);
  }
  return r;
}

/** What the settings document stores: the validated settings, without the legacy monthly fields. */
function stored(settings: PoolSettings) {
  return { poolBp: settings.poolBp, minChainSalesPaise: settings.minChainSalesPaise, bands: settings.bands, bandsConfirmed: settings.bandsConfirmed, manual: settings.manual };
}

/** The pool's share of a year's net profit and the Special admin threshold (logged). */
export async function saveRules(rules: { poolBp: number; minChainSalesPaise: number }, callerUid: string) {
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const current = await settingsInTxn(t);
    const checked = validateSettings({ ...current, ...rules });
    if (!checked.ok) throw new PoolError("INVALID_SETTINGS", "The pool rules have errors.", checked.fieldErrors);
    await writeMoneySettings(t, "adminPool", stored(checked.settings), { byUid: callerUid });
    return checked.settings;
  });
}

/** The five bands (logged); saving them confirms the placeholder shares (Q3). */
export async function saveBands(bands: unknown, callerUid: string) {
  const checkedBands = validateBands(bands);
  if (!checkedBands.ok) throw new PoolError("INVALID_SETTINGS", "The bands have errors.", checkedBands.fieldErrors);
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const current = await settingsInTxn(t);
    const checked = validateSettings({ ...current, bands: checkedBands.bands, bandsConfirmed: true });
    if (!checked.ok) throw new PoolError("INVALID_SETTINGS", "The bands have errors.", checked.fieldErrors);
    await writeMoneySettings(t, "adminPool", stored(checked.settings), { byUid: callerUid });
    return checked.settings;
  });
}

/** Adds someone to the hand list, with a reason (UX §2.6.4). */
export async function addManualEntry(uid: string, action: ManualAction, reason: unknown, callerUid: string) {
  const cleaned = cleanReason(reason);
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const current = await settingsInTxn(t);
    const user = await t.get(db.collection("users").doc(uid));
    if (!user.exists) throw new PoolError("USER_NOT_FOUND", "That user doesn't exist.");
    if (current.manual.some((m) => m.uid === uid)) throw new PoolError("ALREADY_LISTED", "Already on the list");
    const next = {
      ...current,
      manual: [...current.manual, { uid, action, reason: cleaned, at: new Date().toISOString(), by: callerUid }],
    };
    const checked = validateSettings(next);
    if (!checked.ok) throw new PoolError("INVALID_SETTINGS", "The hand list entry has errors.", checked.fieldErrors);
    await writeMoneySettings(t, "adminPool", stored(checked.settings), { byUid: callerUid, reason: cleaned });
    return checked.settings;
  });
}

/** Removes someone from the hand list; the reason is required and goes into the log (plan Rev 5). */
export async function removeManualEntry(uid: string, reason: unknown, callerUid: string) {
  const cleaned = cleanReason(reason);
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const current = await settingsInTxn(t);
    if (!current.manual.some((m) => m.uid === uid)) throw new PoolError("NOT_LISTED", "That person isn't on the list.");
    const next = { ...current, manual: current.manual.filter((m) => m.uid !== uid) };
    await writeMoneySettings(t, "adminPool", stored(next), { byUid: callerUid, reason: cleaned });
    return next;
  });
}

// ---- who is a Special admin ---------------------------------------------------

export interface SpecialAdmin {
  uid: string;
  name: string | null;
  email: string | null;
  chainSalesPaise: number;
  bandId: BandId;
  why: "rule" | "manual";
}

export interface ExcludedAdmin {
  uid: string;
  name: string | null;
  email: string | null;
  chainSalesPaise: number;
  reason: string;
}

export type Reader = {
  query: (q: FirebaseFirestore.Query) => Promise<FirebaseFirestore.QuerySnapshot>;
  getAll: (...refs: FirebaseFirestore.DocumentReference[]) => Promise<FirebaseFirestore.DocumentSnapshot[]>;
};

export const plainReader: Reader = {
  query: (q) => q.get(),
  getAll: (...refs) => (refs.length > 0 ? db.getAll(...refs) : Promise.resolve([])),
};

export const txnReader = (t: Txn): Reader => ({
  query: (q) => t.get(q),
  getAll: (...refs) => (refs.length > 0 ? t.getAll(...refs) : Promise.resolve([])),
});

/** The admin query: everyone whose roles contain `admin` (the candidates). */
export const adminsQuery = () => db.collection("users").where("roles", "array-contains", "admin");

/** A `teamStats` document's chain sales for `fy`, or 0 when it is for another year. */
export function chainSalesFrom(data: FirebaseFirestore.DocumentData | undefined, fy: string): number {
  return data && data.fy === fy && Number.isSafeInteger(data.chainSalesPaise) && data.chainSalesPaise >= 0 ? (data.chainSalesPaise as number) : 0;
}

/**
 * The Special admins among `admins`, with each one's chain sales from
 * `chainSales` and their band, sorted by name, and the people kept out by hand
 * who would otherwise be candidates. More than 200 → 422.
 */
export function classifyAdmins(
  admins: ReadonlyArray<{ id: string; data: FirebaseFirestore.DocumentData }>,
  chainSales: (uid: string) => number,
  settings: PoolSettings
): { eligible: SpecialAdmin[]; excluded: ExcludedAdmin[] } {
  const eligible: SpecialAdmin[] = [];
  const excluded: ExcludedAdmin[] = [];
  for (const { id, data } of admins) {
    const sales = chainSales(id);
    const view = { name: typeof data.name === "string" ? data.name : null, email: typeof data.email === "string" ? data.email : null };
    const r = isSpecialAdmin(id, data, sales, settings);
    if (r.eligible) {
      eligible.push({ uid: id, ...view, chainSalesPaise: sales, bandId: bandFor(sales, settings.bands).id, why: r.why });
      continue;
    }
    const entry = settings.manual.find((m) => m.uid === id && m.action === "exclude");
    const roles = Array.isArray(data.roles) ? data.roles : [];
    if (entry && data.status === "active" && roles.includes("client") && !roles.includes("superadmin")) {
      excluded.push({ uid: id, ...view, chainSalesPaise: sales, reason: entry.reason });
    }
  }
  const byName = (a: { name: string | null; uid: string }, b: { name: string | null; uid: string }) =>
    (a.name ?? a.uid).localeCompare(b.name ?? b.uid) || a.uid.localeCompare(b.uid);
  eligible.sort(byName);
  excluded.sort(byName);
  if (eligible.length > MAX_RECIPIENTS) {
    throw new PoolError("TOO_MANY_SPECIAL_ADMINS", `More than ${MAX_RECIPIENTS} Special admins: too many to pay in one run.`);
  }
  return { eligible, excluded };
}

/** Who qualifies now: the current FY's chain sales from `teamStats`. */
export async function listSpecialAdmins(now = Date.now()) {
  const settings = await readPoolSettings();
  const fy = fyOf(now);
  const admins = await plainReader.query(adminsQuery());
  const stats = await plainReader.getAll(...admins.docs.map((d) => db.collection("teamStats").doc(d.id)));
  const sales = new Map(stats.map((s) => [s.id, chainSalesFrom(s.exists ? s.data() : undefined, fy)]));
  return { fy, settings, ...classifyAdmins(admins.docs.map((d) => ({ id: d.id, data: d.data() })), (uid) => sales.get(uid) ?? 0, settings) };
}

/** The caller's own Special admin status for `/api/me/rank` and the own-view card (UX §2.10, Q10). */
export interface OwnSpecialAdminStatus {
  specialAdmin: boolean;
  fy: string;
  /** False while `teamStats` is still from the year before (the hours after 1 April). */
  figuresCurrent: boolean;
  chainSalesPaise: number;
  band: Pick<Band, "id" | "name"> | null;
  next: { id: BandId; name: string; minChainSalesPaise: number; toGoPaise: number } | null;
  progressPct: number | null;
}

export async function ownSpecialAdminStatus(uid: string, user: { roles?: unknown; status?: unknown }, now = Date.now()): Promise<OwnSpecialAdminStatus> {
  const fy = fyOf(now);
  const [settings, stats] = await Promise.all([readPoolSettings(), db.collection("teamStats").doc(uid).get()]);
  const data = stats.exists ? stats.data() : undefined;
  const chainSalesPaise = chainSalesFrom(data, fy);
  const eligible = isSpecialAdmin(uid, user, chainSalesPaise, settings).eligible;
  if (!eligible) {
    return { specialAdmin: false, fy, figuresCurrent: data?.fy === fy, chainSalesPaise, band: null, next: null, progressPct: null };
  }
  const band = bandFor(chainSalesPaise, settings.bands);
  const next = nextBand(band, settings.bands);
  return {
    specialAdmin: true,
    fy,
    figuresCurrent: data?.fy === fy,
    chainSalesPaise,
    band: { id: band.id, name: band.name },
    next: next ? { id: next.id, name: next.name, minChainSalesPaise: next.minChainSalesPaise, toGoPaise: Math.max(0, next.minChainSalesPaise - chainSalesPaise) } : null,
    progressPct: progressToNext(chainSalesPaise, next),
  };
}
