/**
 * M6.4 E2 — gives every catalogue product a GST rate (plan §2.2, decision 8,
 * SI-29): a product with no `gstBp` gets `gstBp: 0` (0%, exactly what every
 * product was before M6.4, so no price and no commission changes). A `gstBp`
 * that is present but not an integer from 0 to 10000 is reported and never
 * changed: the owner decides.
 *
 * NOTE: deliberately no shebang (as prices-to-paise.mjs): tests import this
 * module. Run it as `node <this file>` or `npm run migrate:gst`.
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
 *
 * Each product is its own transaction that re-reads it, so a re-run (or an
 * admin saving the product in between) is a no-op for that product.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_PROJECT, GuardError, openDb, resolveTarget } from "./prices-to-paise.mjs";
import { parseArgs } from "./m64-roles.mjs";

export { GuardError, openDb, parseArgs, resolveTarget };

/** The highest rate, 100% (`lib/gst.ts` MAX_GST_BP). */
export const MAX_GST_BP = 10000;

export const USAGE = `
Usage: node scripts/migrate/m64-gst.mjs [options]
       npm run migrate:gst -- [options]

Gives every catalogue product a GST rate (M6.4 plan §2.2): a product without
gstBp gets gstBp 0 (0%). Nothing else is changed. DRY RUN by default: prints
the plan and writes nothing.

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
              node --env-file=.env.local scripts/migrate/m64-gst.mjs \\
                --project ${DEV_PROJECT} --i-understand-dev

Actions, per product:
  ok            gstBp is already an integer from 0 to 10000.
  set-zero      no gstBp: gstBp 0 will be written.
  report-only   gstBp present but invalid (a float, negative, above 10000, not
                a number): reported, never changed. The owner decides.

Exit codes: 0 done; 1 done, but some products are report-only or a write
failed; 2 refused (arguments or target).
`;

/**
 * @typedef {{ id: string, name: unknown, gstBp: unknown, action: "ok" | "set-zero" | "report-only" }} Row
 * @typedef {{ rows: Row[], totals: Record<string, number>, errors: Array<{ id: string, message: string }> }} RunResult
 */

const isValidGstBp = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_GST_BP;

/**
 * Plans one product. Pure.
 *
 * @param {string} id
 * @param {Record<string, any> | undefined} data
 * @returns {Row}
 */
export function planProduct(id, data) {
  const row = { id, name: data?.name, gstBp: data?.gstBp, action: "ok" };
  if (data === undefined || !("gstBp" in data)) row.action = "set-zero";
  else if (!isValidGstBp(data.gstBp)) row.action = "report-only";
  return /** @type {Row} */ (row);
}

/**
 * Plans (and with `apply`, writes) every product, in id order.
 *
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ apply?: boolean }} [opts]
 * @returns {Promise<RunResult>}
 */
export async function run(db, { apply = false } = {}) {
  const snap = await db.collection("products").get();
  const rows = snap.docs
    .map((d) => planProduct(d.id, d.data()))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  let writes = 0;
  const errors = [];
  if (apply) {
    for (const row of rows) {
      if (row.action !== "set-zero") continue;
      const ref = db.collection("products").doc(row.id);
      try {
        const wrote = await db.runTransaction(async (t) => {
          const fresh = await t.get(ref);
          if (!fresh.exists || planProduct(row.id, fresh.data()).action !== "set-zero") return false;
          t.update(ref, { gstBp: 0 });
          return true;
        });
        if (wrote) writes++;
      } catch (err) {
        errors.push({ id: row.id, message: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /** @type {Record<string, number>} */
  const totals = { products: rows.length, writes, ok: 0, "set-zero": 0, "report-only": 0 };
  for (const row of rows) totals[row.action] += 1;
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
    `  GST migration (M6.4 E2) — ${apply ? "APPLY" : "DRY RUN (nothing written)"}`,
    "  ---------------------------------------------------------------",
    `  Target   : ${target.mode === "emulator" ? `EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})` : "DEV"}`,
    `  Project  : ${target.projectId}`,
    "",
  ];
  for (const r of rows) {
    const to = r.action === "set-zero" ? "  -> gstBp=0" : "";
    lines.push(`  ${r.id}  name=${fmt(r.name)}  gstBp=${fmt(r.gstBp)}  -> ${r.action}${to}`);
  }
  if (rows.length === 0) lines.push("  (no products)");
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
