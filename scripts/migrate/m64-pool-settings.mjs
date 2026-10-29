/**
 * M6.4 E4 — moves the Special admin pool's settings to the yearly shape (plan
 * §2.4.1, decisions 2, 5, 6; plan §7.3 Q3): `moneySettings/adminPool` gets
 * `poolBp` (10%), `minChainSalesPaise` (₹1), the five default bands (20%
 * each) and `bandsConfirmed: false`; the monthly fields `minBp`, `maxBp` and
 * `minLifetimeSalesPaise` are removed; the hand list is kept as it is. A
 * field already in the yearly shape is kept. The write is logged in
 * `moneySettingsLog` like every settings change (SI-25), by
 * `migration:m6.4`.
 *
 * The defaults are those of `lib/admin-pool/config.ts` (`DEFAULT_SETTINGS`);
 * `tests/m64.migrate-pool-settings.test.ts` pins that they are equal.
 *
 * NOTE: deliberately no shebang (as prices-to-paise.mjs): tests import this
 * module. Run it as `node <this file>` or `npm run migrate:pool-settings`.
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
 * The write is one transaction that re-reads the document, so a re-run is a
 * no-op.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEV_PROJECT, GuardError, openDb, resolveTarget } from "./prices-to-paise.mjs";
import { parseArgs } from "./m64-roles.mjs";

export { GuardError, openDb, parseArgs, resolveTarget };

export const BY_UID = "migration:m6.4";
export const LEGACY_FIELDS = ["minBp", "maxBp", "minLifetimeSalesPaise"];
export const DEFAULT_POOL_BP = 1000;
export const DEFAULT_MIN_CHAIN_SALES_PAISE = 100;
export const DEFAULT_BANDS = [
  { id: "band1", name: "Rank 1", minChainSalesPaise: 100, allocationBp: 2000 },
  { id: "band2", name: "Rank 2", minChainSalesPaise: 1_000_100, allocationBp: 2000 },
  { id: "band3", name: "Rank 3", minChainSalesPaise: 2_500_100, allocationBp: 2000 },
  { id: "band4", name: "Rank 4", minChainSalesPaise: 5_000_100, allocationBp: 2000 },
  { id: "band5", name: "Rank 5", minChainSalesPaise: 7_500_100, allocationBp: 2000 },
];

export const USAGE = `
Usage: node scripts/migrate/m64-pool-settings.mjs [options]
       npm run migrate:pool-settings -- [options]

Moves moneySettings/adminPool to the yearly pool's settings (M6.4 plan
§2.4.1): pool 10%, threshold ₹1, five bands of 20% each (not yet confirmed);
removes minBp, maxBp and minLifetimeSalesPaise; keeps the hand list. Logged.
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
              node --env-file=.env.local scripts/migrate/m64-pool-settings.mjs \\
                --project ${DEV_PROJECT} --i-understand-dev

Actions:
  ok            already in the yearly shape, no monthly fields left.
  create        no settings saved yet: the defaults are written.
  convert       the yearly fields are added (or kept), the monthly ones removed.
  report-only   a stored yearly field or the hand list isn't valid: reported,
                never changed. The owner decides.

Exit codes: 0 done; 1 done, but report-only or a write failed; 2 refused.
`;

const whole = (v) => typeof v === "number" && Number.isSafeInteger(v);
const BOOKKEEPING = ["updatedAt", "updatedBy"];

function withoutBookkeeping(data) {
  if (!data) return null;
  const copy = { ...data };
  for (const k of BOOKKEEPING) delete copy[k];
  return copy;
}

/** Why a stored field can't be kept, or null. */
function problemWith(data) {
  if (data.poolBp !== undefined && (!whole(data.poolBp) || data.poolBp < 1 || data.poolBp > 10000)) return "poolBp is not 1–10000";
  if (data.minChainSalesPaise !== undefined && (!whole(data.minChainSalesPaise) || data.minChainSalesPaise < 0 || data.minChainSalesPaise % 100 !== 0)) {
    return "minChainSalesPaise is not whole rupees";
  }
  if (data.bands !== undefined && (!Array.isArray(data.bands) || data.bands.length !== 5)) return "bands is not a list of 5";
  if (data.manual !== undefined && !Array.isArray(data.manual)) return "manual is not a list";
  return null;
}

/**
 * Plans the document. Pure.
 *
 * @param {Record<string, any> | null} stored  the document without bookkeeping, or null
 * @returns {{ action: "ok" | "create" | "convert" | "report-only", next: Record<string, any> | null, problem?: string }}
 */
export function planSettings(stored) {
  if (stored === null) {
    return {
      action: "create",
      next: { poolBp: DEFAULT_POOL_BP, minChainSalesPaise: DEFAULT_MIN_CHAIN_SALES_PAISE, bands: DEFAULT_BANDS.map((b) => ({ ...b })), bandsConfirmed: false, manual: [] },
    };
  }
  const problem = problemWith(stored);
  if (problem) return { action: "report-only", next: null, problem };
  const next = {
    poolBp: stored.poolBp ?? DEFAULT_POOL_BP,
    minChainSalesPaise: stored.minChainSalesPaise ?? DEFAULT_MIN_CHAIN_SALES_PAISE,
    bands: stored.bands ?? DEFAULT_BANDS.map((b) => ({ ...b })),
    bandsConfirmed: stored.bandsConfirmed === true,
    manual: stored.manual ?? [],
  };
  const same = Object.keys(stored).length === Object.keys(next).length && Object.entries(next).every(([k, v]) => JSON.stringify(stored[k]) === JSON.stringify(v));
  return same ? { action: "ok", next: null } : { action: "convert", next };
}

/**
 * Plans (and with `apply`, writes) `moneySettings/adminPool`.
 *
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ apply?: boolean }} [opts]
 */
export async function run(db, { apply = false } = {}) {
  const { FieldValue } = await import("firebase-admin/firestore");
  const ref = db.collection("moneySettings").doc("adminPool");
  const snap = await ref.get();
  const before = snap.exists ? withoutBookkeeping(snap.data()) : null;
  const plan = planSettings(before);

  let writes = 0;
  const errors = [];
  if (apply && plan.next) {
    try {
      const wrote = await db.runTransaction(async (t) => {
        const fresh = await t.get(ref);
        const freshBefore = fresh.exists ? withoutBookkeeping(fresh.data()) : null;
        const again = planSettings(freshBefore);
        if (!again.next) return false;
        t.set(ref, { ...again.next, updatedAt: FieldValue.serverTimestamp(), updatedBy: BY_UID });
        t.set(db.collection("moneySettingsLog").doc(), {
          setting: "adminPool",
          before: freshBefore,
          after: again.next,
          byUid: BY_UID,
          at: FieldValue.serverTimestamp(),
        });
        return true;
      });
      if (wrote) writes++;
    } catch (err) {
      errors.push({ id: "adminPool", message: err instanceof Error ? err.message : String(err) });
    }
  }
  return { before, plan, totals: { writes, [plan.action]: 1 }, errors };
}

/**
 * @param {Awaited<ReturnType<typeof run>>} result
 * @param {{ target: { mode: "emulator" | "dev", projectId: string }, apply?: boolean }} context
 */
export function formatReport({ before, plan, totals, errors }, { target, apply }) {
  const lines = [
    "",
    `  Pool settings migration (M6.4 E4) — ${apply ? "APPLY" : "DRY RUN (nothing written)"}`,
    "  ---------------------------------------------------------------",
    `  Target   : ${target.mode === "emulator" ? `EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})` : "DEV"}`,
    `  Project  : ${target.projectId}`,
    "",
    `  moneySettings/adminPool  -> ${plan.action}${plan.problem ? ` (${plan.problem})` : ""}`,
    `    before: ${before === null ? "(none)" : JSON.stringify({ ...before, manual: Array.isArray(before.manual) ? `${before.manual.length} entries` : before.manual })}`,
  ];
  if (plan.next) {
    lines.push(`    after : ${JSON.stringify({ ...plan.next, manual: `${plan.next.manual.length} entries` })}`);
    const removed = before ? LEGACY_FIELDS.filter((k) => k in before) : [];
    if (removed.length > 0) lines.push(`    removed: ${removed.join(", ")}`);
  }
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
  return result.plan.action === "report-only" || result.errors.length > 0 ? 1 : 0;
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
