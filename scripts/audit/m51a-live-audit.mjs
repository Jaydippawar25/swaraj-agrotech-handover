#!/usr/bin/env node
/**
 * M5.1a data audit — READ-ONLY, **Firestore emulator only** (M1–M6).
 *
 * Loads collections with firebase-admin, hands them to the pure checks in
 * `m51a-checks.mjs`, and writes a report to `audit/live/`.
 *
 * ENVIRONMENT BOUNDARY (plan §0A, Revision 2)
 *   Until M7 this tool runs against the Firestore emulator ONLY. There is no
 *   cloud/production execution path here: no service-account key is requested,
 *   read or used, and `GOOGLE_APPLICATION_CREDENTIALS` is never consulted.
 *   Auditing real client data is an M7 task (plan §13, M7-1..M7-4), which
 *   re-enables a credentialled path together with the wrong-project guard.
 *
 * Safety:
 *   - Refuses to start unless BOTH `--emulator` is passed and
 *     `FIRESTORE_EMULATOR_HOST` is set.
 *   - Calls ONLY `.get()`. No set/update/delete/batch/runTransaction anywhere.
 *   - Optional `--confirm-project=<id>` must match the independently resolved
 *     project id (the resolution never consults --confirm-project, so the
 *     confirmation is a real check rather than a tautology).
 *   - Reports contain uids, roles, status and sponsor ids only — never names,
 *     emails or phone numbers. `audit/live/` is gitignored and must never be
 *     included in a checkpoint archive.
 *
 * Usage:
 *   npm run audit:emulator
 *
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *     node scripts/audit/m51a-live-audit.mjs --emulator [--confirm-project=demo-swaraj-agrotech]
 */

import fs from "node:fs";
import path from "node:path";
import { runAllChecks, renderMarkdown } from "./m51a-checks.mjs";

/** The single message shown for any attempt to audit something other than the emulator. */
const M7_MESSAGE =
  "Production/cloud audits are an M7 task (see docs/ARCHITECTURE.md → Environment boundary). " +
  "This tool runs against the Firestore emulator only in M1–M6.";

function parseArgs(argv) {
  const args = { confirmProject: null, emulator: false, outDir: "audit/live" };
  for (const a of argv.slice(2)) {
    if (a.startsWith("--confirm-project=")) args.confirmProject = a.split("=")[1];
    else if (a === "--emulator") args.emulator = true;
    else if (a.startsWith("--out-dir=")) args.outDir = a.split("=")[1];
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return args;
}

function die(message) {
  console.error(`\n  ABORTED: ${message}\n`);
  process.exit(1);
}

/**
 * Resolves the target project WITHOUT consulting --confirm-project, so the
 * confirmation actually verifies something. M1–M6 sources: explicit env vars,
 * then .firebaserc's default. (M7 additionally resolves it from the viewer
 * service-account key's own project_id — plan §13, M7-2.)
 */
function resolveProjectId() {
  if (process.env.GOOGLE_CLOUD_PROJECT) return process.env.GOOGLE_CLOUD_PROJECT;
  if (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID) return process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;

  const rcPath = path.resolve(process.cwd(), ".firebaserc");
  if (fs.existsSync(rcPath)) {
    try {
      const rc = JSON.parse(fs.readFileSync(rcPath, "utf8"));
      if (rc?.projects?.default) return rc.projects.default;
    } catch {
      // nothing else to try
    }
  }

  return null;
}

async function main() {
  const args = parseArgs(process.argv);
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;

  // --- Environment boundary: emulator only until M7 (plan §0A, §9.2) ---
  if (!args.emulator) {
    die(
      `--emulator is required.\n` +
        `  ${M7_MESSAGE}`
    );
  }
  if (!emulatorHost) {
    die(
      `FIRESTORE_EMULATOR_HOST is not set, so there is no emulator to audit.\n` +
        `  Start the emulator (npm run test:rules starts one, or\n` +
        `  npx firebase-tools emulators:start --only firestore) and set\n` +
        `  FIRESTORE_EMULATOR_HOST=127.0.0.1:8080.\n` +
        `  ${M7_MESSAGE}`
    );
  }

  const { initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");

  const projectId = resolveProjectId();
  if (!projectId) {
    die(
      "Could not determine the emulator project id.\n" +
        "  Set GOOGLE_CLOUD_PROJECT (or NEXT_PUBLIC_FIREBASE_PROJECT_ID), or add a\n" +
        "  default project to .firebaserc."
    );
  }

  // No credential: the emulator needs none, and none may be used before M7.
  initializeApp({ projectId });

  const db = getFirestore();

  console.log("");
  console.log("  M5.1a Data Audit — READ-ONLY (Firestore emulator)");
  console.log("  -------------------------------------------------");
  console.log(`  Target      : EMULATOR (${emulatorHost})`);
  console.log(`  Project id  : ${projectId}`);

  if (args.confirmProject && projectId !== args.confirmProject) {
    die(
      `Project mismatch.\n` +
        `  Resolved   : ${projectId}\n` +
        `  --confirm  : ${args.confirmProject}\n` +
        `  Refusing to read from a project you did not confirm.`
    );
  }
  console.log(`  Confirmed   : ${args.confirmProject ? "yes" : "n/a (emulator)"}`);
  console.log("");

  // --- Read only. Every call below is a .get(). ---
  const readCollection = async (name) => {
    const snap = await db.collection(name).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  };

  console.log("  Reading collections...");
  const users = await readCollection("users");
  console.log(`    users             : ${users.length}`);
  const invites = await readCollection("invites");
  console.log(`    invites           : ${invites.length}`);
  const productListings = await readCollection("productListings");
  console.log(`    productListings   : ${productListings.length}`);
  const orders = await readCollection("orders");
  console.log(`    orders            : ${orders.length}`);
  const commissions = await readCollection("commissions");
  console.log(`    commissions       : ${commissions.length}`);

  const commissionDoc = await db.collection("settings").doc("commission").get();
  console.log(`    settings/commission: ${commissionDoc.exists ? "present" : "MISSING"}`);
  console.log("");

  const report = runAllChecks({
    users,
    invites,
    orders,
    commissions,
    productListings,
    settings: {
      commission: commissionDoc.exists ? commissionDoc.data() : undefined,
    },
    now: Date.now(),
  });

  // --- Write the report (the only filesystem write; never to Firestore) ---
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.resolve(process.cwd(), args.outDir);
  fs.mkdirSync(outDir, { recursive: true });

  const jsonPath = path.join(outDir, `m51a-${stamp}.json`);
  const mdPath = path.join(outDir, `m51a-${stamp}.md`);
  const meta = { generatedAt: new Date().toISOString(), projectId, target: "emulator" };

  fs.writeFileSync(jsonPath, JSON.stringify({ meta, ...report }, null, 2), "utf8");
  fs.writeFileSync(mdPath, renderMarkdown(report, meta), "utf8");

  console.log("  Results");
  console.log("  -------");
  for (const r of report.results) {
    const flag = r.deployBlocker && r.count > 0 ? "  <-- DATA BLOCKER" : "";
    console.log(`    ${r.id.padEnd(4)} ${String(r.count).padStart(5)}  ${r.title}${flag}`);
  }
  console.log("");
  console.log(`  Total findings : ${report.totalFindings}`);
  console.log(
    report.canDeploy
      ? "  Data gate      : PASS (no blockers)"
      : `  Data gate      : BLOCKED (${report.deployBlockers.join(", ")})`
  );
  console.log("");
  console.log("  Scope: emulator dataset only. Auditing real client data is an M7 task.");
  console.log("");
  console.log(`  Report: ${jsonPath}`);
  console.log(`          ${mdPath}`);
  console.log("");

  process.exit(report.canDeploy ? 0 : 1);
}

main().catch((err) => {
  console.error("\n  Audit failed:", err?.message || err);
  process.exit(1);
});
