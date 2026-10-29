/**
 * M6.3 A3 — backfills the delivery statistics (plan A2) for orders delivered
 * before the delivery hook existed.
 *
 * NOTE: deliberately no shebang (as prices-to-paise.mjs): tests import this
 * module. Run it as `node <this file>` or `npm run migrate:delivery-stats`.
 *
 * DRY RUN BY DEFAULT: it prints the plan and writes nothing unless `--apply`.
 *
 * ENVIRONMENT BOUNDARY (CLAUDE.md): exactly the connection and safety rules of
 * `scripts/migrate/prices-to-paise.mjs` — its own `resolveTarget` and `openDb`
 * are imported, not copied, so the two can never drift apart:
 *   - the emulator: FIRESTORE_EMULATOR_HOST set and a project starting "demo-";
 *   - the dev project: exactly `--project swaraj-agrotech --i-understand-dev`,
 *     with FIRESTORE_EMULATOR_HOST unset and the owner's credentials supplied
 *     by the environment (e.g. `node --env-file=.env.local …`);
 *   - anything else is refused with exit code 2. There is no production path.
 *
 * What it writes is exactly the live hook's writes (`lib/delivery-stats-server.ts`),
 * through the same per-order markers and the same validation and skip rule,
 * which both take from `lib/delivery-stats-rules.mjs`. So it can be re-run
 * safely and never double-counts, and the live hook and a backfill can meet in
 * any order.
 *
 * Dates: an order delivered before M5.2 has no `deliveredAt`; its `updatedAt`
 * is used (then `createdAt`). Each buyer's earliest counted delivery becomes
 * their `memberActivity.firstDeliveredAt` and `firstOrderId`. An existing
 * `memberActivity` document is never changed (plan A2: never updated after).
 *
 * M6.4 E4 (plan §2.4.3 approach (a)): a counted order also adds to
 * `sellerYearTotals/{fy}_{sellerId}` for the financial year of its delivery
 * date, and its marker records the `fy`, as the live hook does. A counted
 * marker written before M6.4 (no `fy`) is `fy-missing`: its year totals are
 * added and its `fy` set, once. Every transaction that writes year totals
 * also bumps `chainSalesInputs/state.version` (an increment, no read), so a
 * yearly pool preview built before the backfill is refused at approval.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_PROJECT, GuardError, openDb, resolveTarget } from "./prices-to-paise.mjs";
import {
  DELIVERY_STATS_COLLECTIONS,
  classifyDeliveredOrder,
  deliveryStatsDocs,
  fyOfMillis,
  markerId,
  yearTotalsDoc,
  yearTotalsId,
} from "../../lib/delivery-stats-rules.mjs";

export { GuardError, openDb, resolveTarget };

export const USAGE = `
Usage: node scripts/migrate/backfill-delivery-stats.mjs [options]
       npm run migrate:delivery-stats -- [options]

Records the delivery statistics (M6.3 plan A2) for every delivered order that
has none yet: the per-order marker, the buyer's first delivery, and the
seller's delivered-sales totals, lifetime and for the financial year (M6.4).
DRY RUN by default: prints the plan and writes nothing.

Options:
  --apply              Write. Without it, nothing is written.
  --project <id>       The project. On the emulator it defaults to
                       GOOGLE_CLOUD_PROJECT, then .firebaserc.
  --i-understand-dev   Required, together with --project ${DEV_PROJECT}, to
                       target the dev project.
  -h, --help           Show this text.

Targets (anything else is refused, exit 2; there is no production path):
  Emulator  FIRESTORE_EMULATOR_HOST set, project id starting "demo-".
  Dev       --project ${DEV_PROJECT} --i-understand-dev, FIRESTORE_EMULATOR_HOST
            unset, and FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY supplied by
            the owner, e.g.:
              node --env-file=.env.local scripts/migrate/backfill-delivery-stats.mjs \\
                --project ${DEV_PROJECT} --i-understand-dev

Actions, per delivered order:
  count            valid; the marker (with its fy), the buyer's first delivery
                   (if new), the seller's totals and year totals will be written.
  skip-<reason>    missing buyerId or sellerId, or amountPaise not a whole
                   number of paise: only a { skipped: true, reason } marker is
                   written, exactly as the live hook does.
  already-done     the marker exists (the live hook or an earlier run).
  fy-missing       a counted marker from before M6.4, without fy: the year
                   totals for its delivery's year are added and its fy set.
  not-paid         delivered but not "paid" (should be impossible): reported,
                   nothing written.

Exit codes: 0 done; 1 done, but some orders were skipped or not paid, or a
write failed; 2 refused (arguments or target).
`;

/**
 * @typedef {{ apply: boolean, project: string | null, iUnderstandDev: boolean, help: boolean }} Options
 * @typedef {{ id: string, buyerId: unknown, sellerId: unknown, amountPaise: unknown, deliveredAtMillis: number | null,
 *   dateSource: "deliveredAt" | "updatedAt" | "createdAt" | "none", fy: string, action: string }} Row
 * @typedef {{ rows: Row[], totals: Record<string, number>, errors: Array<{ id: string, message: string }> }} RunResult
 */

/**
 * The same flags as prices-to-paise.mjs, without its `--drop-legacy`.
 *
 * @param {string[]} argv
 * @returns {Options}
 */
export function parseArgs(argv) {
  /** @type {Options} */
  const opts = { apply: false, project: null, iUnderstandDev: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") opts.apply = true;
    else if (a === "--i-understand-dev") opts.iUnderstandDev = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--project") {
      const v = argv[i + 1];
      if (!v || v.startsWith("--")) throw new GuardError("--project needs a value.");
      opts.project = v;
      i++;
    } else if (a.startsWith("--project=")) {
      opts.project = a.slice("--project=".length);
      if (!opts.project) throw new GuardError("--project needs a value.");
    } else {
      throw new GuardError(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

/** A Firestore timestamp (anything with `toMillis`) or null. */
function asTimestamp(v) {
  return v && typeof v.toMillis === "function" ? v : null;
}

/**
 * When the order was delivered, as well as the data can say: `deliveredAt`
 * (M5.2 and later), else `updatedAt` (the delivery wrote it), else `createdAt`.
 */
export function deliveryDate(data) {
  for (const field of ["deliveredAt", "updatedAt", "createdAt"]) {
    const ts = asTimestamp(data?.[field]);
    if (ts) return { ts, millis: ts.toMillis(), source: field };
  }
  return { ts: null, millis: null, source: "none" };
}

/**
 * Plans one delivered order (marker existence aside). Pure.
 *
 * @param {string} id
 * @param {Record<string, any>} data
 */
export function planOrder(id, data) {
  const date = deliveryDate(data);
  /** @type {Row} */
  const row = {
    id,
    buyerId: data?.buyerId,
    sellerId: data?.sellerId,
    amountPaise: data?.amountPaise,
    deliveredAtMillis: date.millis,
    dateSource: date.source,
    // The delivery's financial year; an order with no date at all counts for the year it is backfilled in.
    fy: fyOfMillis(date.millis ?? Date.now()),
    action: "count",
  };
  if (data?.status !== "paid") {
    row.action = "not-paid";
    return row;
  }
  const c = classifyDeliveredOrder(data);
  if (!c.counted) row.action = `skip-${c.reason}`;
  return row;
}

/** A counted marker (not a skip) written before M6.4: no `fy` yet. */
function needsFy(marker) {
  return Boolean(marker) && marker.skipped !== true && typeof marker.fy !== "string" && typeof marker.sellerId === "string" && Number.isSafeInteger(marker.amountPaise);
}

/** Oldest first; ties by id. Orders with no date at all come last. */
function byDeliveryDate(a, b) {
  const am = a.deliveredAtMillis ?? Number.POSITIVE_INFINITY;
  const bm = b.deliveredAtMillis ?? Number.POSITIVE_INFINITY;
  return am - bm || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * Plans (and with `apply`, writes) every delivered order. Each order is its own
 * transaction that re-reads the order and its marker, so a re-run, or the live
 * hook running in between, is a no-op for that order.
 *
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ apply?: boolean }} [opts]
 * @returns {Promise<RunResult>}
 */
export async function run(db, { apply = false } = {}) {
  const { FieldValue } = await import("firebase-admin/firestore");
  const C = DELIVERY_STATS_COLLECTIONS;

  const snap = await db.collection("orders").where("deliveryStatus", "==", "delivered").get();
  const dataById = new Map(snap.docs.map((d) => [d.id, d.data()]));
  const rows = snap.docs.map((d) => planOrder(d.id, d.data())).sort(byDeliveryDate);

  // Each buyer's earliest counted delivery: their firstDeliveredAt / firstOrderId.
  /** @type {Map<string, { orderId: string, ts: unknown }>} */
  const firstByBuyer = new Map();
  for (const row of rows) {
    if (row.action !== "count" || firstByBuyer.has(row.buyerId)) continue;
    firstByBuyer.set(row.buyerId, { orderId: row.id, ts: deliveryDate(dataById.get(row.id)).ts });
  }

  // Markers that already exist: the live hook, or an earlier run. A counted
  // one without `fy` (before M6.4) still needs its year totals.
  const candidates = rows.filter((r) => r.action === "count" || r.action.startsWith("skip-"));
  for (let i = 0; i < candidates.length; i += 300) {
    const chunk = candidates.slice(i, i + 300);
    const snaps = await db.getAll(...chunk.map((r) => db.collection(C.marker).doc(markerId(r.id))));
    snaps.forEach((s, j) => {
      if (!s.exists) return;
      chunk[j].action = needsFy(s.data()) ? "fy-missing" : "already-done";
    });
  }
  const inputsRef = db.collection("chainSalesInputs").doc("state");

  let writes = 0;
  const errors = [];
  if (apply) {
    for (const row of rows) {
      const orderRef = db.collection("orders").doc(row.id);
      const markerRef = db.collection(C.marker).doc(markerId(row.id));
      if (row.action === "fy-missing") {
        try {
          const wrote = await db.runTransaction(async (t) => {
            const marker = await t.get(markerRef);
            if (!marker.exists || !needsFy(marker.data())) return false;
            const m = marker.data();
            t.set(markerRef, { fy: row.fy }, { merge: true });
            t.set(
              db.collection(C.yearTotals).doc(yearTotalsId(row.fy, m.sellerId)),
              yearTotalsDoc(row.fy, m.sellerId, m.amountPaise, { now: FieldValue.serverTimestamp(), increment: (n) => FieldValue.increment(n) }),
              { merge: true }
            );
            t.set(inputsRef, { version: FieldValue.increment(1) }, { merge: true });
            return true;
          });
          if (wrote) writes++;
        } catch (err) {
          errors.push({ id: row.id, message: err instanceof Error ? err.message : String(err) });
        }
        continue;
      }
      if (row.action !== "count" && !row.action.startsWith("skip-")) continue;
      try {
        const wrote = await db.runTransaction(async (t) => {
          const fresh = await t.get(orderRef);
          if (!fresh.exists) return false;
          const data = fresh.data();
          if (data.deliveryStatus !== "delivered" || data.status !== "paid") return false;
          if ((await t.get(markerRef)).exists) return false;

          const c = classifyDeliveredOrder(data);
          const first = c.counted ? firstByBuyer.get(c.buyerId) : undefined;
          const docs = deliveryStatsDocs(row.id, c, {
            now: FieldValue.serverTimestamp(),
            firstDeliveredAt: first?.ts ?? FieldValue.serverTimestamp(),
            increment: (n) => FieldValue.increment(n),
            fy: row.fy,
          });
          if (!c.counted) {
            t.set(markerRef, docs.marker);
            return true;
          }
          const activityRef = db.collection(C.activity).doc(c.buyerId);
          const activity = await t.get(activityRef);
          t.set(markerRef, docs.marker);
          if (!activity.exists) {
            t.set(activityRef, { ...docs.activity, firstOrderId: first?.orderId ?? row.id });
          }
          t.set(db.collection(C.totals).doc(c.sellerId), docs.totals, { merge: true });
          t.set(db.collection(C.yearTotals).doc(yearTotalsId(row.fy, c.sellerId)), docs.yearTotals, { merge: true });
          t.set(inputsRef, { version: FieldValue.increment(1) }, { merge: true });
          return true;
        });
        if (wrote) writes++;
      } catch (err) {
        errors.push({ id: row.id, message: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /** @type {Record<string, number>} */
  const totals = { orders: rows.length, writes };
  for (const row of rows) totals[row.action] = (totals[row.action] ?? 0) + 1;
  totals["dated-by-updatedAt"] = rows.filter((r) => r.dateSource === "updatedAt").length;
  totals["dated-by-createdAt"] = rows.filter((r) => r.dateSource === "createdAt").length;
  totals["no-date"] = rows.filter((r) => r.dateSource === "none").length;
  return { rows, totals, errors };
}

const fmt = (v) => (v === undefined ? "-" : JSON.stringify(v));

/**
 * Renders the plan and the summary as the lines the CLI prints.
 *
 * @param {RunResult} result
 * @param {{ target: { mode: "emulator" | "dev", projectId: string }, apply?: boolean }} context
 * @returns {string}
 */
export function formatReport({ rows, totals, errors }, { target, apply }) {
  const lines = [
    "",
    `  Delivery statistics backfill — ${apply ? "APPLY" : "DRY RUN (nothing written)"}`,
    "  ---------------------------------------------------------------",
    `  Target   : ${target.mode === "emulator" ? `EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})` : "DEV"}`,
    `  Project  : ${target.projectId}`,
    "",
  ];
  for (const r of rows) {
    const date = r.deliveredAtMillis === null ? "-" : new Date(r.deliveredAtMillis).toISOString();
    lines.push(
      `  ${r.id}  buyer=${fmt(r.buyerId)}  seller=${fmt(r.sellerId)}  amountPaise=${fmt(r.amountPaise)}  ` +
        `delivered=${date} (${r.dateSource})  -> ${r.action}  fy=${r.fy}`
    );
  }
  if (rows.length === 0) lines.push("  (no delivered orders)");
  lines.push("", "  Summary");
  for (const [k, v] of Object.entries(totals)) lines.push(`    ${k.padEnd(28)} ${v}`);
  for (const e of errors) lines.push(`  WRITE FAILED ${e.id}: ${e.message}`);
  lines.push("");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function isMain() {
  return process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

async function main() {
  let opts;
  let target;
  try {
    opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(USAGE);
      return 0;
    }
    target = resolveTarget(opts);
  } catch (err) {
    if (err instanceof GuardError) {
      console.error(`\n  REFUSED: ${err.message}\n`);
      return 2;
    }
    throw err;
  }

  const db = await openDb(target);
  const result = await run(db, opts);
  console.log(formatReport(result, { target, ...opts }));

  const problems =
    Object.entries(result.totals)
      .filter(([k]) => k.startsWith("skip-") || k === "not-paid")
      .reduce((n, [, v]) => n + v, 0) + result.errors.length;
  return problems > 0 ? 1 : 0;
}

if (isMain()) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`\n  FAILED: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exit(1);
    }
  );
}
