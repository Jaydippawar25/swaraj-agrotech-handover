/**
 * M5.2 P6 step 2 — writes integer `pricePaise` onto every catalogue product.
 *
 * NOTE: deliberately no shebang. tests/m52.migrate-prices.test.ts imports this
 * module, and Vite does not strip a shebang from an imported module (the same
 * reason as scripts/audit/seed-emulator.mjs). Run it as `node <this file>`.
 *
 * DRY RUN BY DEFAULT: it prints the plan and writes nothing unless `--apply`.
 *
 * ENVIRONMENT BOUNDARY (CLAUDE.md): the Firestore emulator and the dev/demo
 * project only. There is no production path:
 *   - the emulator: FIRESTORE_EMULATOR_HOST set and a project starting "demo-";
 *   - the dev project: exactly `--project swaraj-agrotech --i-understand-dev`,
 *     with FIRESTORE_EMULATOR_HOST unset;
 *   - anything else is refused with exit code 2.
 *
 * Credentials come only from the environment the owner provides, e.g.
 * `node --env-file=.env.local ...`, through the same variables the app uses
 * (FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY). This script never opens, reads
 * or prints an env file or a key, and it never falls back to ambient Google
 * credentials.
 *
 * Its functions are exported so the tests can drive it without shelling out.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEV_PROJECT = "swaraj-agrotech";
const APP_NAME = "prices-to-paise";
const ROUNDING_EPSILON = 1e-9;

export const USAGE = `
Usage: node scripts/migrate/prices-to-paise.mjs [options]
       npm run migrate:prices -- [options]

Writes integer \`pricePaise\` onto every product in \`products\` (M5.2 P6).
DRY RUN by default: prints the plan and writes nothing.

Options:
  --apply              Write. Without it, nothing is written.
  --drop-legacy        Instead of migrating, delete \`price\` from products whose
                       \`pricePaise\` equals Math.round(price * 100). Dry run
                       unless combined with --apply. (B7 only.)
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
              node --env-file=.env.local scripts/migrate/prices-to-paise.mjs \\
                --project ${DEV_PROJECT} --i-understand-dev

Actions, per product:
  write                 pricePaise is missing; it will be set.
  skip-already-correct  pricePaise is already the right integer.
  fix-mismatch          pricePaise is present but wrong or not an integer.
  missing-price-error   no valid price or pricePaise; nothing is written.
  (--drop-legacy)  drop-price | skip-no-price | keep-no-paise | keep-mismatch

ROUNDED marks a price whose price * 100 is not an integer (within 1e-9).

Exit codes: 0 done; 1 done, but some products had missing-price-error (or
keep-* under --drop-legacy) or a write failed; 2 refused (arguments or target).
`;

/**
 * @typedef {{ apply: boolean, dropLegacy: boolean, project: string | null, iUnderstandDev: boolean, help: boolean }} Options
 * @typedef {{ mode: "emulator" | "dev", projectId: string }} Target
 * @typedef {{ id: string, name: string, price: unknown, pricePaise: unknown, computedPaise: number | null, rounded: boolean, action: string }} Row
 * @typedef {{ rows: Row[], totals: Record<string, number>, errors: Array<{ id: string, message: string }> }} RunResult
 */

/** A refusal: bad arguments or a target outside the environment boundary. */
export class GuardError extends Error {
  constructor(message) {
    super(message);
    this.name = "GuardError";
  }
}

/**
 * @param {string[]} argv
 * @returns {Options}
 */
export function parseArgs(argv) {
  /** @type {Options} */
  const opts = { apply: false, dropLegacy: false, project: null, iUnderstandDev: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") opts.apply = true;
    else if (a === "--drop-legacy") opts.dropLegacy = true;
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

/** The emulator project from env, then .firebaserc. Never from a credential. */
function defaultEmulatorProject(env) {
  if (env.GOOGLE_CLOUD_PROJECT) return env.GOOGLE_CLOUD_PROJECT;
  const rcPath = path.resolve(process.cwd(), ".firebaserc");
  if (fs.existsSync(rcPath)) {
    try {
      return JSON.parse(fs.readFileSync(rcPath, "utf8"))?.projects?.default ?? null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The environment guard. Returns `{ mode: "emulator" | "dev", projectId }` or
 * throws a GuardError. Pure apart from reading `.firebaserc` for the emulator
 * default; takes `env` so tests never touch `process.env`.
 *
 * @param {{ project?: string | null, iUnderstandDev?: boolean }} [opts]
 * @param {Record<string, string | undefined>} [env]
 * @returns {Target}
 */
export function resolveTarget({ project = null, iUnderstandDev = false } = {}, env = process.env) {
  if (env.FIRESTORE_EMULATOR_HOST) {
    const projectId = project ?? defaultEmulatorProject(env);
    if (!projectId || !projectId.startsWith("demo-")) {
      throw new GuardError(
        `Refusing project "${projectId ?? "(none)"}" on the emulator: only project ids starting ` +
          `with "demo-" are allowed there. To target the dev project, unset FIRESTORE_EMULATOR_HOST.`
      );
    }
    return { mode: "emulator", projectId };
  }

  if (project === DEV_PROJECT) {
    if (!iUnderstandDev) {
      throw new GuardError(`Refusing the dev project without --i-understand-dev.`);
    }
    // The credential must be for the dev project too. Names only, never values.
    for (const key of ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", "GOOGLE_CLOUD_PROJECT", "GCLOUD_PROJECT"]) {
      if (env[key] && env[key] !== DEV_PROJECT) {
        throw new GuardError(`Refusing: ${key} names a different project than "${DEV_PROJECT}".`);
      }
    }
    if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
      throw new GuardError(
        "Refusing: FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY are not set. Supply the dev " +
          "credentials from your environment, e.g. node --env-file=.env.local ..."
      );
    }
    return { mode: "dev", projectId: DEV_PROJECT };
  }

  throw new GuardError(
    `Refusing project "${project ?? "(none)"}". Allowed: the Firestore emulator with a "demo-" ` +
      `project, or --project ${DEV_PROJECT} --i-understand-dev. There is no other target.`
  );
}

/**
 * Opens Firestore for a resolved target, in its own named app.
 *
 * @param {Target} target
 * @param {Record<string, string | undefined>} [env]
 * @returns {Promise<import("firebase-admin/firestore").Firestore>}
 */
export async function openDb(target, env = process.env) {
  const { initializeApp, getApps, cert } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const name = `${APP_NAME}:${target.projectId}`;
  let app = getApps().find((a) => a.name === name);
  if (!app) {
    const options = { projectId: target.projectId };
    if (target.mode === "dev") {
      options.credential = cert({
        projectId: target.projectId,
        clientEmail: env.FIREBASE_CLIENT_EMAIL,
        privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      });
    }
    app = initializeApp(options, name);
  }
  return getFirestore(app);
}

const isValidPrice = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const isValidPaise = (v) => Number.isInteger(v) && v >= 0;

/**
 * Plans the migration for one product. Pure.
 *
 * @param {string} id
 * @param {Record<string, any> | undefined} data
 * @returns {Row}
 */
export function planMigrate(id, data) {
  /** @type {Row} */
  const row = {
    id,
    name: data?.name ?? "",
    price: data?.price,
    pricePaise: data?.pricePaise,
    computedPaise: null,
    rounded: false,
    action: "missing-price-error",
  };
  if (!isValidPrice(data?.price)) {
    // Already migrated and the legacy field dropped: nothing to do.
    if (data?.price === undefined && isValidPaise(data?.pricePaise)) row.action = "skip-already-correct";
    return row;
  }
  const exact = data.price * 100;
  row.computedPaise = Math.round(exact);
  row.rounded = Math.abs(exact - row.computedPaise) > ROUNDING_EPSILON;
  if (data.pricePaise === undefined) row.action = "write";
  else if (data.pricePaise === row.computedPaise) row.action = "skip-already-correct";
  else row.action = "fix-mismatch";
  return row;
}

/**
 * Plans `--drop-legacy` for one product. Pure.
 *
 * @param {string} id
 * @param {Record<string, any> | undefined} data
 * @returns {Row}
 */
export function planDropLegacy(id, data) {
  /** @type {Row} */
  const row = {
    id,
    name: data?.name ?? "",
    price: data?.price,
    pricePaise: data?.pricePaise,
    computedPaise: null,
    rounded: false,
    action: "skip-no-price",
  };
  if (data?.price === undefined) return row;
  if (!isValidPaise(data?.pricePaise)) {
    row.action = "keep-no-paise";
    return row;
  }
  if (isValidPrice(data.price)) {
    const exact = data.price * 100;
    row.computedPaise = Math.round(exact);
    row.rounded = Math.abs(exact - row.computedPaise) > ROUNDING_EPSILON;
  }
  row.action = row.computedPaise !== null && data.pricePaise === row.computedPaise ? "drop-price" : "keep-mismatch";
  return row;
}

const WRITING_ACTIONS = new Set(["write", "fix-mismatch", "drop-price"]);

/**
 * Plans (and with `apply`, writes) every product. Each write is its own
 * transaction that re-reads the product and re-plans it, so a concurrent admin
 * edit is never overwritten with a stale value, and a re-run is a no-op.
 *
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ apply?: boolean, dropLegacy?: boolean }} [opts]
 * @returns {Promise<RunResult>}
 */
export async function run(db, { apply = false, dropLegacy = false } = {}) {
  const { FieldValue } = await import("firebase-admin/firestore");
  const plan = dropLegacy ? planDropLegacy : planMigrate;
  const snap = await db.collection("products").get();
  const rows = snap.docs
    .map((d) => plan(d.id, d.data()))
    .sort((a, b) => a.id.localeCompare(b.id));

  let writes = 0;
  const errors = [];
  if (apply) {
    for (const row of rows) {
      if (!WRITING_ACTIONS.has(row.action)) continue;
      const ref = db.collection("products").doc(row.id);
      try {
        const wrote = await db.runTransaction(async (t) => {
          const fresh = await t.get(ref);
          if (!fresh.exists) return false;
          const now = plan(fresh.id, fresh.data());
          if (!WRITING_ACTIONS.has(now.action)) return false;
          if (dropLegacy) t.update(ref, { price: FieldValue.delete() });
          else t.update(ref, { pricePaise: now.computedPaise });
          return true;
        });
        if (wrote) writes++;
      } catch (err) {
        errors.push({ id: row.id, message: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /** @type {Record<string, number>} */
  const totals = { products: rows.length, writes };
  for (const row of rows) totals[row.action] = (totals[row.action] ?? 0) + 1;
  totals.rounded = rows.filter((r) => r.rounded).length;
  return { rows, totals, errors };
}

const fmt = (v) => (v === undefined ? "-" : JSON.stringify(v));

/**
 * Renders the plan and totals as the lines the CLI prints.
 *
 * @param {RunResult} result
 * @param {{ target: Target, apply?: boolean, dropLegacy?: boolean }} context
 * @returns {string}
 */
export function formatReport({ rows, totals, errors }, { target, apply, dropLegacy }) {
  const lines = [
    "",
    `  Prices to paise — ${dropLegacy ? "DROP LEGACY price" : "MIGRATE"} — ${apply ? "APPLY" : "DRY RUN (nothing written)"}`,
    "  ---------------------------------------------------------------",
    `  Target   : ${target.mode === "emulator" ? `EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})` : "DEV"}`,
    `  Project  : ${target.projectId}`,
    "",
  ];
  for (const r of rows) {
    lines.push(
      `  ${r.id}  name=${fmt(r.name)}  price=${fmt(r.price)}  pricePaise=${fmt(r.pricePaise)}  ` +
        `computed=${fmt(r.computedPaise ?? undefined)}${r.rounded ? "  ROUNDED" : ""}  -> ${r.action}`
    );
  }
  if (rows.length === 0) lines.push("  (no products)");
  lines.push("", "  Totals");
  for (const [k, v] of Object.entries(totals)) lines.push(`    ${k.padEnd(22)} ${v}`);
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
    (result.totals["missing-price-error"] ?? 0) +
    (result.totals["keep-no-paise"] ?? 0) +
    (result.totals["keep-mismatch"] ?? 0) +
    result.errors.length;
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
