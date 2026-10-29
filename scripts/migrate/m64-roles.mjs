/**
 * M6.4 E1 — moves every account onto one of the three role sets (plan §2.1,
 * decision 1, SI-28): a legacy Admin-only account (`["admin"]`) becomes
 * Admin + client (`["admin","client"]`). Nothing else is ever changed: any
 * other roles that aren't one of the three sets are reported for the owner to
 * decide (plan §7 Q14).
 *
 * NOTE: deliberately no shebang (as prices-to-paise.mjs): tests import this
 * module. Run it as `node <this file>` or `npm run migrate:roles`.
 *
 * DRY RUN BY DEFAULT: it prints the plan and writes nothing unless `--apply`.
 *
 * ENVIRONMENT BOUNDARY (CLAUDE.md): exactly the connection and safety rules of
 * `scripts/migrate/prices-to-paise.mjs` — its own `resolveTarget` and `openDb`
 * are imported, not copied, so they can never drift apart:
 *   - the emulator: FIRESTORE_EMULATOR_HOST set and a project starting "demo-";
 *   - the dev project: exactly `--project swaraj-agrotech --i-understand-dev`,
 *     with FIRESTORE_EMULATOR_HOST unset and the owner's credentials supplied
 *     by the environment (e.g. `node --env-file=.env.local …`);
 *   - anything else is refused with exit code 2. There is no production path.
 *
 * Each conversion is its own transaction that re-reads the user, so a re-run
 * (or a role change in between) is a no-op for that user. The report names
 * users by id only.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_PROJECT, GuardError, openDb, resolveTarget } from "./prices-to-paise.mjs";

export { GuardError, openDb, resolveTarget };

/** The three role sets, in canonical order (`lib/roles.ts` ROLE_SETS). */
export const ROLE_SETS = [["client"], ["admin", "client"], ["superadmin"]];
const LEGACY_ADMIN = ["admin"];
const ADMIN_CLIENT = ["admin", "client"];

export const USAGE = `
Usage: node scripts/migrate/m64-roles.mjs [options]
       npm run migrate:roles -- [options]

Moves every user onto one of the three role sets (M6.4 plan §2.1): a legacy
Admin-only account ["admin"] becomes Admin + client ["admin","client"].
Nothing else is changed. DRY RUN by default: prints the plan and writes nothing.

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
              node --env-file=.env.local scripts/migrate/m64-roles.mjs \\
                --project ${DEV_PROJECT} --i-understand-dev

Actions, per user:
  ok            already one of ["client"], ["admin","client"], ["superadmin"].
  convert       ["admin"]: will become ["admin","client"].
  report-only   anything else (another combination, another order, junk or
                missing roles): reported, never changed. The owner decides.

Exit codes: 0 done; 1 done, but some users are report-only or a write failed;
2 refused (arguments or target).
`;

/**
 * @typedef {{ apply: boolean, project: string | null, iUnderstandDev: boolean, help: boolean }} Options
 * @typedef {{ id: string, roles: unknown, action: "ok" | "convert" | "report-only" }} Row
 * @typedef {{ rows: Row[], totals: Record<string, number>, errors: Array<{ id: string, message: string }> }} RunResult
 */

/**
 * The same flags as backfill-delivery-stats.mjs.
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

/** Whether `roles` is exactly `set`, order included. */
function sameList(roles, set) {
  return Array.isArray(roles) && roles.length === set.length && set.every((r, i) => roles[i] === r);
}

/**
 * Plans one user. Pure.
 *
 * @param {string} id
 * @param {Record<string, any> | undefined} data
 * @returns {Row}
 */
export function planUser(id, data) {
  const roles = data?.roles;
  if (ROLE_SETS.some((set) => sameList(roles, set))) return { id, roles, action: "ok" };
  if (sameList(roles, LEGACY_ADMIN)) return { id, roles, action: "convert" };
  return { id, roles, action: "report-only" };
}

/**
 * Plans (and with `apply`, writes) every user, in id order.
 *
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ apply?: boolean }} [opts]
 * @returns {Promise<RunResult>}
 */
export async function run(db, { apply = false } = {}) {
  const { FieldValue } = await import("firebase-admin/firestore");

  const snap = await db.collection("users").get();
  const rows = snap.docs
    .map((d) => planUser(d.id, d.data()))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  let writes = 0;
  const errors = [];
  if (apply) {
    for (const row of rows) {
      if (row.action !== "convert") continue;
      const ref = db.collection("users").doc(row.id);
      try {
        const wrote = await db.runTransaction(async (t) => {
          const fresh = await t.get(ref);
          if (!fresh.exists || planUser(row.id, fresh.data()).action !== "convert") return false;
          t.update(ref, { roles: ADMIN_CLIENT, updatedAt: FieldValue.serverTimestamp() });
          return true;
        });
        if (wrote) writes++;
      } catch (err) {
        errors.push({ id: row.id, message: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /** @type {Record<string, number>} */
  const totals = { users: rows.length, writes, ok: 0, convert: 0, "report-only": 0 };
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
    `  Roles migration (M6.4 E1) — ${apply ? "APPLY" : "DRY RUN (nothing written)"}`,
    "  ---------------------------------------------------------------",
    `  Target   : ${target.mode === "emulator" ? `EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})` : "DEV"}`,
    `  Project  : ${target.projectId}`,
    "",
  ];
  for (const r of rows) {
    const to = r.action === "convert" ? `  -> ${JSON.stringify(ADMIN_CLIENT)}` : "";
    lines.push(`  ${r.id}  roles=${fmt(r.roles)}  -> ${r.action}${to}`);
  }
  if (rows.length === 0) lines.push("  (no users)");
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
