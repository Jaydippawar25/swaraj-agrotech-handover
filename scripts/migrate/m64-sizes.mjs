/**
 * M6.4 E3a — moves the catalogue onto sizes and packs (plan §2.3, decision 9,
 * SI-30, Q30). In order, each document in its own transaction that re-reads it:
 *   1. products: no `sizes` and a valid `pricePaise` → one size
 *      `{ id: "standard", label: "Standard", amount: null, unit: null, pricePaise }`,
 *      `fromPricePaise`, and `pricePaise` removed;
 *   2. listings: no `offers` → `offers.standard = { packSize: 1, availablePacks:
 *      availableQty, active: true }`, and `availableQty` removed (a missing
 *      `availableQty` is 0 stock, as every reader treated it);
 *   3. carts: every item without `sizeId` gains `sizeId: "standard"`,
 *      `sizeLabel: "Standard"`, `packSize: 1`.
 * Orders are never touched: verify and refund read an item without `sizeId`
 * as "standard", pack 1. Anything that can't be converted safely is reported
 * and left as it is. Re-runnable: a converted document is `already-done`.
 *
 * NOTE: deliberately no shebang (as prices-to-paise.mjs): tests import this
 * module. Run it as `node <this file>` or `npm run migrate:sizes`.
 *
 * DRY RUN BY DEFAULT: it prints the plan and writes nothing unless `--apply`.
 *
 * ENVIRONMENT BOUNDARY (CLAUDE.md): exactly the connection and safety rules of
 * `scripts/migrate/prices-to-paise.mjs` — its own `resolveTarget` and `openDb`
 * are imported, not copied:
 *   - the emulator: FIRESTORE_EMULATOR_HOST set and a project starting "demo-";
 *   - the dev project: exactly `--project swaraj-agrotech --i-understand-dev`,
 *     with FIRESTORE_EMULATOR_HOST unset and the owner's credentials supplied
 *     by the environment (e.g. `node --env-file=.env.local …`);
 *   - anything else is refused with exit code 2. There is no production path.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_PROJECT, GuardError, openDb, resolveTarget } from "./prices-to-paise.mjs";
import { parseArgs } from "./m64-roles.mjs";

export { GuardError, openDb, parseArgs, resolveTarget };

/** `lib/catalogue/sizes.ts`: the migrated size, the price cap and the stock cap. */
export const STANDARD = { id: "standard", label: "Standard" };
export const MAX_SIZE_PRICE_PAISE = 10_000_000;
export const MAX_AVAILABLE_PACKS = 1_000_000;

export const USAGE = `
Usage: node scripts/migrate/m64-sizes.mjs [options]
       npm run migrate:sizes -- [options]

Moves the catalogue onto sizes and packs (M6.4 plan §2.3): every product gets
one "Standard" size at its current price, every listing keeps its stock as a
Standard pack of 1, every cart line gains the Standard size, pack 1. Orders are
not touched. DRY RUN by default: prints the plan and writes nothing.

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
              node --env-file=.env.local scripts/migrate/m64-sizes.mjs \\
                --project ${DEV_PROJECT} --i-understand-dev

Actions, per document:
  convert       will be converted as above.
  already-done  already has sizes (product), offers (listing) or a size on
                every line (cart).
  report-only   can't be converted safely (a product with no valid price, a
                listing whose stock isn't a whole number from 0 to 1,000,000,
                a cart whose items aren't a list of objects): reported, never
                changed. The owner decides.

Exit codes: 0 done; 1 done, but something is report-only or a write failed;
2 refused (arguments or target).
`;

/**
 * @typedef {"products" | "productListings" | "carts"} Collection
 * @typedef {{ collection: Collection, id: string, action: "convert" | "already-done" | "report-only", detail: string }} Row
 * @typedef {{ rows: Row[], totals: Record<string, number>, errors: Array<{ collection: Collection, id: string, message: string }> }} RunResult
 */

const isPrice = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_SIZE_PRICE_PAISE;
const isStock = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_AVAILABLE_PACKS;
const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

/** Plans one product. Pure. */
export function planProduct(id, data) {
  if (Array.isArray(data?.sizes)) return { collection: "products", id, action: "already-done", detail: `${data.sizes.length} sizes` };
  if (!isPrice(data?.pricePaise)) {
    return { collection: "products", id, action: "report-only", detail: `pricePaise=${JSON.stringify(data?.pricePaise ?? null)}` };
  }
  return { collection: "products", id, action: "convert", detail: `Standard at ${data.pricePaise} paise` };
}

/** The product's new fields (`pricePaise` is removed by the caller). */
export function productSizes(pricePaise) {
  return {
    sizes: [{ id: STANDARD.id, amount: null, unit: null, label: STANDARD.label, pricePaise }],
    fromPricePaise: pricePaise,
  };
}

/** Plans one listing. Pure. */
export function planListing(id, data) {
  if (isObject(data?.offers)) return { collection: "productListings", id, action: "already-done", detail: "has offers" };
  const qty = data?.availableQty === undefined ? 0 : data.availableQty;
  if (!isStock(qty)) {
    return { collection: "productListings", id, action: "report-only", detail: `availableQty=${JSON.stringify(data?.availableQty)}` };
  }
  return { collection: "productListings", id, action: "convert", detail: `Standard pack of 1, ${qty} packs` };
}

/** The listing's offers for its stock. */
export function listingOffers(availableQty) {
  return { [STANDARD.id]: { packSize: 1, availablePacks: availableQty === undefined ? 0 : availableQty, active: true } };
}

/** Plans one cart. Pure. */
export function planCart(id, data) {
  const items = data?.items;
  if (items === undefined) return { collection: "carts", id, action: "already-done", detail: "no items" };
  if (!Array.isArray(items) || !items.every(isObject)) {
    return { collection: "carts", id, action: "report-only", detail: "items is not a list of objects" };
  }
  const missing = items.filter((i) => i.sizeId === undefined).length;
  if (missing === 0) return { collection: "carts", id, action: "already-done", detail: `${items.length} lines` };
  return { collection: "carts", id, action: "convert", detail: `${missing} of ${items.length} lines to Standard, pack 1` };
}

/** The cart's items with the Standard size on every line that has none. */
export function cartItems(items) {
  return items.map((i) => (i.sizeId === undefined ? { ...i, sizeId: STANDARD.id, sizeLabel: STANDARD.label, packSize: 1 } : i));
}

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Plans (and with `apply`, writes) products, then listings, then carts.
 *
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ apply?: boolean }} [opts]
 * @returns {Promise<RunResult>}
 */
export async function run(db, { apply = false } = {}) {
  const { FieldValue } = await import("firebase-admin/firestore");
  const steps = [
    {
      collection: "products",
      plan: planProduct,
      write: (t, ref, data) => t.update(ref, { ...productSizes(data.pricePaise), pricePaise: FieldValue.delete() }),
    },
    {
      collection: "productListings",
      plan: planListing,
      write: (t, ref, data) => t.update(ref, { offers: listingOffers(data.availableQty), availableQty: FieldValue.delete() }),
    },
    {
      collection: "carts",
      plan: planCart,
      write: (t, ref, data) => t.update(ref, { items: cartItems(data.items) }),
    },
  ];

  /** @type {Row[]} */
  const rows = [];
  const errors = [];
  let writes = 0;
  for (const step of steps) {
    const snap = await db.collection(step.collection).get();
    const planned = snap.docs.map((d) => step.plan(d.id, d.data())).sort(byId);
    rows.push(...planned);
    if (!apply) continue;
    for (const row of planned) {
      if (row.action !== "convert") continue;
      const ref = db.collection(step.collection).doc(row.id);
      try {
        const wrote = await db.runTransaction(async (t) => {
          const fresh = await t.get(ref);
          if (!fresh.exists || step.plan(row.id, fresh.data()).action !== "convert") return false;
          step.write(t, ref, fresh.data());
          return true;
        });
        if (wrote) writes++;
      } catch (err) {
        errors.push({ collection: step.collection, id: row.id, message: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /** @type {Record<string, number>} */
  const totals = { documents: rows.length, writes };
  for (const row of rows) {
    const key = `${row.collection} ${row.action}`;
    totals[key] = (totals[key] ?? 0) + 1;
  }
  totals["report-only"] = rows.filter((r) => r.action === "report-only").length;
  return { rows, totals, errors };
}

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
    `  Sizes migration (M6.4 E3a) — ${apply ? "APPLY" : "DRY RUN (nothing written)"}`,
    "  ---------------------------------------------------------------",
    `  Target   : ${target.mode === "emulator" ? `EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})` : "DEV"}`,
    `  Project  : ${target.projectId}`,
    "",
  ];
  for (const r of rows) lines.push(`  ${r.collection}/${r.id}  ${r.detail}  -> ${r.action}`);
  if (rows.length === 0) lines.push("  (nothing to migrate)");
  lines.push("", "  Summary");
  for (const [k, v] of Object.entries(totals)) lines.push(`    ${k.padEnd(32)} ${v}`);
  for (const e of errors) lines.push(`  WRITE FAILED ${e.collection}/${e.id}: ${e.message}`);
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
  return result.totals["report-only"] + result.errors.length > 0 ? 1 : 0;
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
