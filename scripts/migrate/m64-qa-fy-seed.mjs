/**
 * M6.4 E4 — demo data for the owner's QA of the yearly pool (plan §7.3, Q6).
 * Dev and the emulator only.
 *
 * Dev has no completed financial year with sales until 1 April 2027, so the
 * yearly pool can't be previewed or approved there. This script writes
 * **marked** demo totals for FY 2025–26 — `sellerYearTotals/FY2025-26_{uid}`
 * with `demoSeed: true` — for three active Admin + client accounts, so that one
 * lands in band 1, one in band 3 and one in band 5 by chain sales, and band 2
 * stays empty (to show "Not paid"). It bumps `chainSalesInputs/state.version`
 * whenever it writes or removes, as any change to a year's totals must.
 *
 * - The amounts are ₹5,000, ₹30,000 and ₹80,000 of own sales. Each account's
 *   chain sales are its own plus everyone's below it (the sponsor tree as it is
 *   now), so the script tries every way of handing the three amounts out and
 *   keeps the first that gives bands 1, 3 and 5 with band 2 empty; if none
 *   does, it is report-only and writes nothing.
 * - The bands are those in `moneySettings/adminPool`, else the defaults.
 * - It refuses (report-only) when FY 2025–26 already has a total that isn't
 *   demo data, or when there are fewer than three such accounts.
 * - `--remove` deletes **only** the documents marked `demoSeed: true`. Wallet
 *   credits of an approved demo year are real ledger entries and stay.
 * - `--two-accounts` (the owner's decision of 2026-10-26, for dev's two Admin +
 *   client accounts): ₹5,000 and ₹80,000, one account in band 1 and the other
 *   in band 5, bands 2–4 empty; otherwise the same rules.
 *
 * NOTE: deliberately no shebang (as prices-to-paise.mjs): tests import this
 * module. Run it as `node <this file>` or `npm run migrate:qa-fy-seed`.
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
import { parseArgs as parseBaseArgs } from "./m64-roles.mjs";
import { DEFAULT_BANDS } from "./m64-pool-settings.mjs";

export { GuardError, openDb, resolveTarget };

export const SEED_FY = "FY2025-26";
/** Own sales handed out, in paise: ₹5,000, ₹30,000, ₹80,000. */
export const SEED_AMOUNTS = [500_000, 3_000_000, 8_000_000];
/** The bands the three accounts must land in, in the order of `SEED_AMOUNTS`'s intent. */
export const TARGET_BANDS = ["band1", "band3", "band5"];
/** `--two-accounts`: ₹5,000 and ₹80,000, into bands 1 and 5. */
export const SEED_AMOUNTS_TWO = [500_000, 8_000_000];
export const TARGET_BANDS_TWO = ["band1", "band5"];

/** The amounts and target bands for 3 accounts (the default) or 2 (`--two-accounts`). */
export function seedShape(twoAccounts = false) {
  return twoAccounts
    ? { count: 2, amounts: SEED_AMOUNTS_TWO, targets: TARGET_BANDS_TWO }
    : { count: 3, amounts: SEED_AMOUNTS, targets: TARGET_BANDS };
}

export const USAGE = `
Usage: node scripts/migrate/m64-qa-fy-seed.mjs [options]
       npm run migrate:qa-fy-seed -- [options]

Writes marked demo totals for ${SEED_FY} (sellerYearTotals, demoSeed: true) for
three active Admin + client accounts: one each in bands 1, 3 and 5 by chain
sales, band 2 empty (M6.4 plan §7.3 Q6). Dev and the emulator only. DRY RUN by
default: prints the plan and writes nothing.

Options:
  --apply              Write. Without it, nothing is written.
  --remove             Delete the demo totals (only documents marked demoSeed).
  --two-accounts       Two accounts instead of three: one in band 1 (₹5,000),
                       one in band 5 (₹80,000), bands 2–4 empty.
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
              node --env-file=.env.local scripts/migrate/m64-qa-fy-seed.mjs \\
                --project ${DEV_PROJECT} --i-understand-dev

Actions:
  write         a demo total will be written (or corrected).
  ok            the demo total is already there.
  remove        (--remove) a demo total will be deleted.
  report-only   fewer than three accounts (two with --two-accounts), a non-demo ${SEED_FY} total, or no
                way to reach bands 1, 3 and 5: nothing is written.

Exit codes: 0 done; 1 done, but report-only or a write failed; 2 refused.
`;

/**
 * `m64-roles.mjs`' flags plus `--remove` and `--two-accounts`.
 *
 * @param {string[]} argv
 */
export function parseArgs(argv) {
  const remove = argv.includes("--remove");
  const twoAccounts = argv.includes("--two-accounts");
  return { ...parseBaseArgs(argv.filter((a) => a !== "--remove" && a !== "--two-accounts")), remove, twoAccounts };
}

const sameRoles = (roles, set) => Array.isArray(roles) && roles.length === set.length && set.every((r, i) => roles[i] === r);

/** Active Admin + client accounts (not superadmin), by id. */
export function candidatesOf(users) {
  return users
    .filter((u) => u.data?.status === "active" && sameRoles(u.data?.roles, ["admin", "client"]))
    .map((u) => u.id)
    .sort();
}

/** Own + everyone below, at every depth (as `lib/admin-pool/chain-sales.ts`, for these few accounts). */
export function chainSalesOf(uid, sponsors, own) {
  let total = 0;
  for (const [id, value] of own) {
    let cur = id;
    const seen = new Set();
    while (cur && !seen.has(cur)) {
      if (cur === uid) {
        total += value;
        break;
      }
      seen.add(cur);
      cur = sponsors.get(cur) ?? null;
    }
  }
  return total;
}

/** The highest band whose minimum the chain sales reach; below band 1 is band 1 (Q1). */
export function bandOf(chainSalesPaise, bands) {
  let found = bands[0];
  for (const b of bands) if (chainSalesPaise >= b.minChainSalesPaise) found = b;
  return found.id;
}

function permutations(xs) {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
}

/**
 * Plans the seed. Pure.
 *
 * @param {{ users: Array<{ id: string, data: Record<string, any> }>, totals: Array<{ id: string, data: Record<string, any> }>, bands: Array<{ id: string, minChainSalesPaise: number }>, twoAccounts?: boolean }} input
 */
export function planSeed({ users, totals, bands, twoAccounts = false }) {
  const { count, amounts: seedAmounts, targets } = seedShape(twoAccounts);
  const foreign = totals.filter((t) => t.data?.demoSeed !== true);
  if (foreign.length > 0) {
    return { ok: false, problem: `${SEED_FY} already has ${foreign.length} total(s) that aren't demo data`, rows: [] };
  }
  const chosen = candidatesOf(users).slice(0, count);
  if (chosen.length < count) {
    return { ok: false, problem: `only ${chosen.length} active Admin + client account(s); ${count} are needed`, rows: [], candidates: chosen };
  }
  const sponsors = new Map(users.map((u) => [u.id, typeof u.data?.sponsorId === "string" && u.data.sponsorId ? u.data.sponsorId : null]));
  const existing = new Map(totals.map((t) => [t.data?.sellerId ?? t.id.slice(SEED_FY.length + 1), t.data?.deliveredSalesPaise]));
  for (const amounts of permutations(seedAmounts)) {
    const own = new Map(chosen.map((uid, i) => [uid, amounts[i]]));
    const rows = chosen.map((uid, i) => {
      const chainSalesPaise = chainSalesOf(uid, sponsors, own);
      return {
        uid,
        sponsorId: sponsors.get(uid) ?? null,
        ownSalesPaise: amounts[i],
        chainSalesPaise,
        bandId: bandOf(chainSalesPaise, bands),
        action: existing.get(uid) === amounts[i] ? "ok" : "write",
      };
    });
    const got = rows.map((r) => r.bandId).sort();
    if (JSON.stringify(got) === JSON.stringify(targets)) {
      const stale = [...existing.keys()].filter((uid) => !chosen.includes(uid));
      return { ok: true, rows, stale };
    }
  }
  return { ok: false, problem: `no way to hand out the amounts that gives ${targets.join(", ")} (sponsor links between the accounts)`, rows: [] };
}

/**
 * Plans (and with `apply`, writes or removes) the demo totals.
 *
 * @param {import("firebase-admin/firestore").Firestore} db
 * @param {{ apply?: boolean, remove?: boolean }} [opts]
 */
export async function run(db, { apply = false, remove = false, twoAccounts = false } = {}) {
  const { FieldValue } = await import("firebase-admin/firestore");
  const col = db.collection("sellerYearTotals");
  const inputsRef = db.collection("chainSalesInputs").doc("state");
  const errors = [];
  let writes = 0;

  if (remove) {
    const demo = await col.where("demoSeed", "==", true).get();
    const rows = demo.docs.map((d) => ({ id: d.id, action: "remove" }));
    if (apply && rows.length > 0) {
      try {
        await db.runTransaction(async (t) => {
          const fresh = await t.getAll(...demo.docs.map((d) => d.ref));
          const marked = fresh.filter((s) => s.exists && s.data()?.demoSeed === true);
          for (const s of marked) t.delete(s.ref);
          if (marked.length > 0) t.set(inputsRef, { version: FieldValue.increment(1) }, { merge: true });
          writes = marked.length;
        });
      } catch (err) {
        errors.push({ id: "remove", message: err instanceof Error ? err.message : String(err) });
      }
    }
    return { mode: "remove", rows, plan: null, totals: { remove: rows.length, writes }, errors };
  }

  const [usersSnap, totalsSnap, settingsSnap] = await Promise.all([
    db.collection("users").select("roles", "status", "sponsorId").get(),
    col.where("fy", "==", SEED_FY).get(),
    db.collection("moneySettings").doc("adminPool").get(),
  ]);
  const stored = settingsSnap.exists ? settingsSnap.data()?.bands : null;
  const bands = Array.isArray(stored) && stored.length === 5 ? stored : DEFAULT_BANDS;
  const plan = planSeed({
    users: usersSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
    totals: totalsSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
    bands,
    twoAccounts,
  });

  if (apply && plan.ok && plan.rows.some((r) => r.action === "write")) {
    try {
      await db.runTransaction(async (t) => {
        // Re-read: a non-demo total that appeared in between refuses the write.
        const fresh = await t.get(col.where("fy", "==", SEED_FY));
        if (fresh.docs.some((d) => d.data()?.demoSeed !== true)) throw new Error(`${SEED_FY} now has a total that isn't demo data.`);
        for (const r of plan.rows) {
          if (r.action !== "write") continue;
          t.set(col.doc(`${SEED_FY}_${r.uid}`), {
            fy: SEED_FY,
            sellerId: r.uid,
            deliveredSalesPaise: r.ownSalesPaise,
            deliveredOrders: 1,
            demoSeed: true,
            updatedAt: FieldValue.serverTimestamp(),
          });
          writes++;
        }
        t.set(inputsRef, { version: FieldValue.increment(1) }, { merge: true });
      });
    } catch (err) {
      writes = 0;
      errors.push({ id: "seed", message: err instanceof Error ? err.message : String(err) });
    }
  }
  /** @type {Record<string, number>} */
  const totals = { accounts: plan.rows.length, writes, write: 0, ok: 0, "report-only": plan.ok ? 0 : 1 };
  for (const r of plan.rows) totals[r.action] += 1;
  return { mode: "seed", rows: plan.rows, plan, totals, errors };
}

const rupees = (paise) => `₹${(paise / 100).toLocaleString("en-IN")}`;

/**
 * @param {Awaited<ReturnType<typeof run>>} result
 * @param {{ target: { mode: "emulator" | "dev", projectId: string }, apply?: boolean }} context
 */
export function formatReport({ mode, rows, plan, totals, errors }, { target, apply }) {
  const lines = [
    "",
    `  QA demo year ${SEED_FY} (M6.4 E4, Q6) — ${mode === "remove" ? "REMOVE, " : ""}${apply ? "APPLY" : "DRY RUN (nothing written)"}`,
    "  ---------------------------------------------------------------",
    `  Target   : ${target.mode === "emulator" ? `EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})` : "DEV"}`,
    `  Project  : ${target.projectId}`,
    "",
  ];
  if (mode === "remove") {
    for (const r of rows) lines.push(`  sellerYearTotals/${r.id}  -> remove`);
    if (rows.length === 0) lines.push("  (no demo totals)");
  } else if (!plan.ok) {
    lines.push(`  REPORT-ONLY: ${plan.problem}`);
    if (plan.candidates) lines.push(`  accounts: ${plan.candidates.length ? plan.candidates.join(", ") : "(none)"}`);
  } else {
    const chosen = new Set(rows.map((r) => r.uid));
    for (const r of rows) {
      lines.push(`  ${r.uid}  own=${rupees(r.ownSalesPaise)}  chain=${rupees(r.chainSalesPaise)}  band=${r.bandId}  -> ${r.action}`);
    }
    lines.push("", "  Sponsors (each account's sponsor; another chosen account is marked)");
    for (const r of rows) {
      const s = r.sponsorId === null ? "(none)" : `${r.sponsorId}${chosen.has(r.sponsorId) ? " (a chosen account)" : ""}`;
      lines.push(`  ${r.uid}  sponsor=${s}`);
    }
    if (plan.stale.length > 0) lines.push(`  (other demo totals kept: ${plan.stale.join(", ")}; --remove deletes them)`);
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
  return (result.totals["report-only"] ?? 0) + result.errors.length > 0 ? 1 : 0;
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
