import { db, FieldValue } from "@/lib/firebase-admin";
import { requireActiveCallerInTxn } from "@/lib/server-guards";
import { creditWalletEntry } from "@/lib/wallet-server";
import { completedFysOf, fyLabel, isCompletedFy, lastCompletedFy } from "@/lib/fy";
import { MAX_NET_PROFIT_PAISE, MAX_RECIPIENTS, yearPoolMaths, type BandId, type PoolSettings } from "@/lib/admin-pool/config";
import { ChainSalesError, sumSubtrees } from "@/lib/admin-pool/chain-sales";
import {
  PoolError,
  adminsQuery,
  classifyAdmins,
  cleanReason,
  settingsInTxn,
} from "@/lib/admin-pool/special-admins-server";

/**
 * M6.4 E4 — the yearly Special admin pool (plan §2.4.4; decision 5; SI-32).
 *
 * `adminPoolYears/{fy}` (e.g. `FY2025-26`), for a completed financial year:
 * 1. **Draft** (`saveYearDraft`): the net profit in whole rupees; saving
 *    clears the preview and bumps `version`.
 * 2. **Preview** (`previewYear`): outside a transaction, the users count
 *    (≤ 20,000), every user's sponsor, that year's `sellerYearTotals` and the
 *    `chainSalesInputs` version give each member's chain sales
 *    (`sumSubtrees`). Then one transaction: the caller (SI-7) → the year →
 *    the settings → `chainSalesInputs` (the same version, else one retry,
 *    then 409 `STALE_PREVIEW`) → the admin query; the preview is stored with
 *    the settings snapshot, the inputs version, every candidate's chain sales,
 *    the recipients, every band and the totals; `version` bumped.
 * 3. **Approve** (`approveYear`): one transaction re-reads the caller, the
 *    year (same version, a preview), the settings (equal to the snapshot),
 *    `chainSalesInputs` (same version) and the admin query, and rebuilds the
 *    preview from the fresh users and the stored chain sales; **any**
 *    difference is 409 `STALE_PREVIEW` and nothing is paid. Then every
 *    credit's read, then the writes: one `creditWalletEntry` per recipient,
 *    id `wallet_txn_adminpool_{fy}_{uid}`, `admin_pool`, `referenceId` the FY;
 *    the year → `approved`, locked forever.
 * 4. **Close without paying** (`closeYear`, plan §7.3 Q5): a reason of 1–200
 *    characters; the year is locked as `closed` with who, when and why;
 *    nothing is paid.
 * 5. **Discard** (`discardYear`): a draft only.
 *
 * Every write comes after every read in its transaction; the maths is
 * `yearPoolMaths` (BigInt); every remainder is recorded as kept.
 */

const yearRef = (fy: string) => db.collection("adminPoolYears").doc(fy);
export const chainSalesInputsRef = () => db.collection("chainSalesInputs").doc("state");
export const MAX_USERS = 20_000;

type Txn = FirebaseFirestore.Transaction;

export interface YearRecipient {
  uid: string;
  name: string | null;
  bandId: BandId;
  chainSalesPaise: number;
  sharePaise: number;
  why: "rule" | "manual";
}

export interface YearBandRow {
  bandId: BandId;
  name: string;
  minChainSalesPaise: number;
  allocationBp: number;
  bandSharePaise: number;
  members: number;
  sharePaise: number;
  paidPaise: number;
  keptPaise: number;
  paid: boolean;
}

export interface YearPreview {
  netProfitPaise: number;
  settings: { poolBp: number; minChainSalesPaise: number; bands: PoolSettings["bands"]; manual: PoolSettings["manual"] };
  inputsVersion: number;
  chainSalesByUid: Record<string, number>;
  recipients: YearRecipient[];
  bands: YearBandRow[];
  poolPaise: number;
  allocationRoundingPaise: number;
  payTotalPaise: number;
  companyKeepsPaise: number;
  previewedAt: string;
}

function assertCompleted(fy: string, now: number) {
  if (!isCompletedFy(fy, now)) throw new PoolError("FY_NOT_COMPLETED", "Choose a financial year that has ended.");
}

function assertOpen(year: FirebaseFirestore.DocumentData | null | undefined, fy: string) {
  if (year?.status === "approved") throw new PoolError("ALREADY_APPROVED", `${fyLabel(fy)} has already been paid.`);
  if (year?.status === "closed") throw new PoolError("ALREADY_CLOSED", `${fyLabel(fy)} was closed without paying.`);
}

/** The settings the preview is built from, compared again at approval. */
function snapshotOf(settings: PoolSettings): YearPreview["settings"] {
  return { poolBp: settings.poolBp, minChainSalesPaise: settings.minChainSalesPaise, bands: settings.bands, manual: settings.manual };
}

const versionOf = (snap: FirebaseFirestore.DocumentSnapshot) => {
  const v = snap.exists ? snap.data()?.version : 0;
  return Number.isSafeInteger(v) ? (v as number) : 0;
};

/** Each member's chain sales for `fy`, from the sponsor tree now and that year's totals (outside a transaction). */
async function chainSalesFor(fy: string) {
  const usersCol = db.collection("users");
  const total = (await usersCol.count().get()).data().count;
  if (total > MAX_USERS) {
    throw new PoolError("TOO_MANY_USERS", `There are ${total.toLocaleString("en-IN")} users, more than the ${MAX_USERS.toLocaleString("en-IN")} the yearly pool can add up in one go.`);
  }
  const [usersSnap, totalsSnap, inputs] = await Promise.all([
    usersCol.select("sponsorId").get(),
    db.collection("sellerYearTotals").where("fy", "==", fy).get(),
    chainSalesInputsRef().get(),
  ]);
  const sponsors = new Map<string, string | null>();
  for (const d of usersSnap.docs) {
    const s = d.data().sponsorId;
    sponsors.set(d.id, typeof s === "string" && s.length > 0 ? s : null);
  }
  const own = new Map<string, number>();
  for (const d of totalsSnap.docs) {
    const data = d.data();
    if (typeof data.sellerId === "string" && Number.isSafeInteger(data.deliveredSalesPaise) && data.deliveredSalesPaise >= 0) {
      own.set(data.sellerId, (own.get(data.sellerId) ?? 0) + (data.deliveredSalesPaise as number));
    }
  }
  try {
    return { chain: sumSubtrees(sponsors, own), inputsVersion: versionOf(inputs) };
  } catch (error: unknown) {
    if (error instanceof ChainSalesError) throw new PoolError("SPONSOR_CYCLE", error.message);
    throw error;
  }
}

/** Builds the preview from the candidates and their chain sales; refuses what can't be paid. */
function buildPreview(
  netProfitPaise: number,
  settings: PoolSettings,
  admins: ReadonlyArray<{ id: string; data: FirebaseFirestore.DocumentData }>,
  chainSalesByUid: Record<string, number>,
  inputsVersion: number,
  now: number
): YearPreview {
  const { eligible } = classifyAdmins(admins, (uid) => chainSalesByUid[uid] ?? 0, settings);
  if (eligible.length === 0) throw new PoolError("NO_SPECIAL_ADMINS", "No Special admins this year — nothing can be paid.");
  const members = (bandId: BandId) => eligible.filter((a) => a.bandId === bandId).length;
  const maths = yearPoolMaths(
    netProfitPaise,
    settings.poolBp,
    settings.bands.map((b) => ({ bandId: b.id, allocationBp: b.allocationBp, members: members(b.id) }))
  );
  const tooSmall = maths.bands.find((b) => b.members > 0 && b.sharePaise === 0);
  if (tooSmall) {
    const name = settings.bands.find((b) => b.id === tooSmall.bandId)?.name ?? tooSmall.bandId;
    throw new PoolError(
      "POOL_TOO_SMALL",
      `The pool is too small to give each Special admin in ${name} at least ₹0.01. Raise the net profit, the pool's share or ${name}'s share.`
    );
  }
  const shareOf = new Map(maths.bands.map((b) => [b.bandId, b.sharePaise]));
  return {
    netProfitPaise,
    settings: snapshotOf(settings),
    inputsVersion,
    chainSalesByUid,
    recipients: eligible.map((a) => ({
      uid: a.uid,
      name: a.name,
      bandId: a.bandId,
      chainSalesPaise: a.chainSalesPaise,
      sharePaise: shareOf.get(a.bandId) ?? 0,
      why: a.why,
    })),
    bands: maths.bands.map((b) => {
      const band = settings.bands.find((x) => x.id === b.bandId)!;
      return { ...b, name: band.name, minChainSalesPaise: band.minChainSalesPaise };
    }),
    poolPaise: maths.poolPaise,
    allocationRoundingPaise: maths.allocationRoundingPaise,
    payTotalPaise: maths.payTotalPaise,
    companyKeepsPaise: maths.companyKeepsPaise,
    previewedAt: new Date(now).toISOString(),
  };
}

async function adminsInTxn(t: Txn) {
  const snap = await t.get(adminsQuery());
  if (snap.size > MAX_RECIPIENTS) {
    throw new PoolError("TOO_MANY_SPECIAL_ADMINS", `More than ${MAX_RECIPIENTS} admins: too many to pay in one run.`);
  }
  return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
}

const stable = (v: unknown) => JSON.stringify(v);

// ---- the year list ------------------------------------------------------------------

/** Every completed FY with any `sellerYearTotals`, newest first (Q29), with its pool record. */
export async function listYears(now = Date.now()) {
  const totals = await db.collection("sellerYearTotals").select("fy").get();
  const fys = completedFysOf(
    totals.docs.map((d) => d.data().fy).filter((fy): fy is string => typeof fy === "string"),
    now
  );
  const snaps = fys.length > 0 ? await db.getAll(...fys.map(yearRef)) : [];
  return fys.map((fy, i) => ({ fy, record: snaps[i].exists ? (snaps[i].data() ?? null) : null }));
}

/** The overview's reminder (Q5): the last completed FY, if it had delivered sales and is neither paid nor closed. */
export async function poolNotRunYear(now = Date.now()): Promise<string | null> {
  const fy = lastCompletedFy(now);
  const [sales, year] = await Promise.all([db.collection("sellerYearTotals").where("fy", "==", fy).limit(1).get(), yearRef(fy).get()]);
  if (sales.empty) return null;
  const status = year.exists ? year.data()?.status : null;
  return status === "approved" || status === "closed" ? null : fy;
}

// ---- draft, preview, approve, close, discard ------------------------------------------

export async function saveYearDraft(fy: string, netProfitPaise: number, callerUid: string, now = Date.now()) {
  assertCompleted(fy, now);
  if (!Number.isSafeInteger(netProfitPaise) || netProfitPaise <= 0 || netProfitPaise % 100 !== 0 || netProfitPaise > MAX_NET_PROFIT_PAISE) {
    throw new PoolError("INVALID_SETTINGS", "Enter whole rupees above ₹0, up to ₹1,000 crore.", { netProfit: "Enter whole rupees above ₹0, up to ₹1,000 crore." });
  }
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const snap = await t.get(yearRef(fy));
    const year = snap.exists ? snap.data() : null;
    assertOpen(year, fy);
    const version = versionOf(snap) + 1;
    const record = { fy, status: "draft" as const, netProfitPaise, version, preview: null };
    t.set(yearRef(fy), {
      ...record,
      createdAt: year?.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: callerUid,
    });
    return record;
  });
}

class InputsMoved extends Error {}

export async function previewYear(fy: string, callerUid: string, now = Date.now()) {
  assertCompleted(fy, now);
  for (let attempt = 0; attempt < 2; attempt++) {
    const { chain, inputsVersion } = await chainSalesFor(fy);
    try {
      return await db.runTransaction(async (t) => {
        await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
        const snap = await t.get(yearRef(fy));
        if (!snap.exists) throw new PoolError("NOT_FOUND", "Save the draft first.");
        const year = snap.data() ?? {};
        assertOpen(year, fy);
        const settings = await settingsInTxn(t);
        if (versionOf(await t.get(chainSalesInputsRef())) !== inputsVersion) throw new InputsMoved();
        const admins = await adminsInTxn(t);
        const chainSalesByUid = Object.fromEntries(admins.map((a) => [a.id, chain.get(a.id) ?? 0]));
        const preview = buildPreview(year.netProfitPaise as number, settings, admins, chainSalesByUid, inputsVersion, now);
        const version = versionOf(snap) + 1;
        t.update(yearRef(fy), { preview, version, updatedAt: FieldValue.serverTimestamp(), updatedBy: callerUid });
        return { fy, status: "draft" as const, netProfitPaise: year.netProfitPaise as number, version, preview };
      });
    } catch (error: unknown) {
      if (!(error instanceof InputsMoved)) throw error;
    }
  }
  throw new PoolError("STALE_PREVIEW", "Sponsors or sales changed while the preview was built. Update the preview again.");
}

const STALE = "Something changed since this preview (settings, sponsors or Special admins). Check the new preview before paying.";

export async function approveYear(fy: string, version: number, callerUid: string, now = Date.now()) {
  assertCompleted(fy, now);
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const snap = await t.get(yearRef(fy));
    if (!snap.exists) throw new PoolError("NOT_FOUND", "There is no draft for this year.");
    const year = snap.data() ?? {};
    assertOpen(year, fy);
    const stored = year.preview as YearPreview | null | undefined;
    if (year.version !== version || !stored) throw new PoolError("STALE_PREVIEW", STALE);

    // Re-check everything the preview was built from, inside this transaction.
    const settings = await settingsInTxn(t);
    if (stable(snapshotOf(settings)) !== stable(stored.settings)) throw new PoolError("STALE_PREVIEW", STALE);
    if (versionOf(await t.get(chainSalesInputsRef())) !== stored.inputsVersion) throw new PoolError("STALE_PREVIEW", STALE);
    const admins = await adminsInTxn(t);
    if (admins.some((a) => !Object.hasOwn(stored.chainSalesByUid, a.id))) throw new PoolError("STALE_PREVIEW", STALE);
    const fresh = buildPreview(stored.netProfitPaise, settings, admins, stored.chainSalesByUid, stored.inputsVersion, now);
    const key = (p: YearPreview) =>
      stable([p.recipients.map((r) => [r.uid, r.bandId, r.sharePaise]), p.bands.map((b) => [b.bandId, b.members, b.sharePaise, b.paidPaise, b.keptPaise]), p.poolPaise, p.payTotalPaise, p.companyKeepsPaise]);
    if (key(fresh) !== key(stored)) throw new PoolError("STALE_PREVIEW", STALE);

    // Every credit's read, before any write (creditWalletEntry reads its id).
    const label = fyLabel(fy);
    const writes: Array<() => void> = [];
    for (const r of fresh.recipients) {
      const write = await creditWalletEntry(t, db, {
        id: `wallet_txn_adminpool_${fy}_${r.uid}`,
        userId: r.uid,
        type: "admin_pool",
        amountPaise: r.sharePaise,
        referenceId: fy,
        label,
      });
      if (write) writes.push(write);
    }

    for (const w of writes) w();
    t.update(yearRef(fy), {
      status: "approved",
      version: version + 1,
      approved: { ...fresh, previewedAt: stored.previewedAt },
      approvedAt: FieldValue.serverTimestamp(),
      approvedBy: callerUid,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { fy, status: "approved" as const, payTotalPaise: fresh.payTotalPaise, recipients: fresh.recipients.length };
  });
}

/** Q5: locks a year that won't be paid, with the reason; nothing is credited. */
export async function closeYear(fy: string, reason: unknown, callerUid: string, now = Date.now()) {
  assertCompleted(fy, now);
  const cleaned = cleanReason(reason);
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const snap = await t.get(yearRef(fy));
    const year = snap.exists ? snap.data() : null;
    assertOpen(year, fy);
    t.set(yearRef(fy), {
      fy,
      status: "closed",
      netProfitPaise: year?.netProfitPaise ?? null,
      version: versionOf(snap) + 1,
      preview: null,
      closedReason: cleaned,
      closedAt: FieldValue.serverTimestamp(),
      closedBy: callerUid,
      createdAt: year?.createdAt ?? FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: callerUid,
    });
    return { fy, status: "closed" as const, closedReason: cleaned };
  });
}

/** Discards a draft; an approved or closed year can never be discarded. */
export async function discardYear(fy: string, callerUid: string) {
  return db.runTransaction(async (t) => {
    await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
    const snap = await t.get(yearRef(fy));
    if (!snap.exists) throw new PoolError("NOT_FOUND", "There is no draft for this year.");
    assertOpen(snap.data(), fy);
    t.delete(yearRef(fy));
    return { fy };
  });
}
