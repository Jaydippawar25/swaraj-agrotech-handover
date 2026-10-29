/**
 * Seeds the Firestore **emulator** with a committed audit fixture (plan §7.10).
 *
 * NOTE: deliberately no `#!/usr/bin/env node` shebang. This module is imported
 * by tests/m51b.fixtures.test.ts, and Vite does not strip a shebang from an
 * imported module, so Node would fail to parse it ("Invalid or unexpected
 * token"). The npm script runs it as `node scripts/audit/seed-emulator.mjs`,
 * so the shebang was never needed.
 *
 * ENVIRONMENT BOUNDARY (CLAUDE.md, plan §0A): emulator only until M7. This
 * script refuses to run unless `FIRESTORE_EMULATOR_HOST` is set AND the
 * resolved project id starts with `demo-`, so it can never touch a real project.
 * It uses no credential.
 *
 * Usage:
 *   npm run seed:emulator -- --dataset=anomaly
 *   npm run seed:emulator -- --dataset=clean
 *
 * Its functions are exported so tests can reuse them without shelling out.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURE_DIR = path.join(HERE, "fixtures");
export const DATASETS = ["anomaly", "clean"];

/** Collections written by the fixtures, in write order. */
const COLLECTIONS = ["users", "invites", "orders", "commissions", "productListings", "settings"];

/**
 * Hard guard: emulator only, demo project only. Throws rather than exiting so
 * tests can assert on it.
 */
export function assertEmulatorOnly(projectId = resolveProjectId()) {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error(
      "FIRESTORE_EMULATOR_HOST is not set. This script seeds the Firestore emulator only " +
        "(see CLAUDE.md -> Environment boundary). Seeding a cloud project is an M7 task."
    );
  }
  if (!projectId || !projectId.startsWith("demo-")) {
    throw new Error(
      `Refusing to seed project "${projectId}": only emulator projects whose id starts with ` +
        `"demo-" may be seeded (see CLAUDE.md -> Environment boundary).`
    );
  }
  return projectId;
}

/** Resolves the project id from env, then .firebaserc. Never from a credential. */
export function resolveProjectId() {
  if (process.env.GOOGLE_CLOUD_PROJECT) return process.env.GOOGLE_CLOUD_PROJECT;
  const rcPath = path.resolve(process.cwd(), ".firebaserc");
  if (fs.existsSync(rcPath)) {
    try {
      const rc = JSON.parse(fs.readFileSync(rcPath, "utf8"));
      if (rc?.projects?.default) return rc.projects.default;
    } catch {
      /* fall through */
    }
  }
  return null;
}

/** Loads a fixture by name and returns the parsed object. */
export function loadFixture(dataset) {
  if (!DATASETS.includes(dataset)) {
    throw new Error(`Unknown dataset "${dataset}". Expected one of: ${DATASETS.join(", ")}`);
  }
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, `${dataset}.json`), "utf8"));
}

/** Loads the expected-outcome table. */
export function loadExpected() {
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "expected.json"), "utf8"));
}

/**
 * Replaces `{ "__timestamp": "+7d" }` markers with real Firestore Timestamps so
 * fixtures never expire. Supports `+Nd` / `-Nd`.
 */
function materialize(value, Timestamp) {
  if (Array.isArray(value)) return value.map((v) => materialize(v, Timestamp));
  if (value && typeof value === "object") {
    if (typeof value.__timestamp === "string") {
      const m = /^([+-])(\d+)d$/.exec(value.__timestamp);
      if (!m) throw new Error(`Bad __timestamp marker: ${value.__timestamp}`);
      const sign = m[1] === "-" ? -1 : 1;
      const ms = Date.now() + sign * Number(m[2]) * 24 * 3600 * 1000;
      return Timestamp.fromDate(new Date(ms));
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = materialize(v, Timestamp);
    return out;
  }
  return value;
}

/** Initialises firebase-admin against the emulator (no credential) and returns the db. */
export async function getEmulatorDb() {
  const projectId = assertEmulatorOnly();
  const { initializeApp, getApps } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  if (!getApps().length) initializeApp({ projectId });
  return getFirestore();
}

/** Wipes the emulator database through the emulator's own reset endpoint. */
export async function clearEmulator() {
  const projectId = assertEmulatorOnly();
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const url = `http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`;
  const res = await fetch(url, { method: "DELETE" });
  if (!res.ok) {
    throw new Error(`Emulator reset failed (${res.status} ${res.statusText}) at ${url}`);
  }
}

/**
 * Clears the emulator and writes the named dataset.
 * Returns per-collection document counts.
 */
export async function seedDataset(dataset, { clear = true } = {}) {
  assertEmulatorOnly();
  const fixture = loadFixture(dataset);
  const { Timestamp } = await import("firebase-admin/firestore");
  const db = await getEmulatorDb();

  if (clear) await clearEmulator();

  // One batched commit: fast enough to run comfortably inside a test, and it
  // lands atomically so a dataset can never be observed half-written.
  const batch = db.batch();
  const written = {};
  for (const col of COLLECTIONS) {
    const docs = fixture[col] || {};
    let n = 0;
    for (const [id, data] of Object.entries(docs)) {
      batch.set(db.collection(col).doc(id), materialize(data, Timestamp));
      n++;
    }
    written[col] = n;
  }
  await batch.commit();
  return written;
}

/**
 * Reads back everything the audit checks consume. Shared by the fixtures test so
 * the test and the runner agree on the dataset shape.
 */
export async function readAuditDataset(db) {
  const read = async (name) => {
    const snap = await db.collection(name).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  };
  const commissionDoc = await db.collection("settings").doc("commission").get();
  return {
    users: await read("users"),
    invites: await read("invites"),
    orders: await read("orders"),
    commissions: await read("commissions"),
    productListings: await read("productListings"),
    settings: {
      commission: commissionDoc.exists ? commissionDoc.data() : undefined,
    },
    now: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function isMain() {
  return process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

async function main() {
  let dataset = "anomaly";
  for (const a of process.argv.slice(2)) {
    if (a.startsWith("--dataset=")) dataset = a.split("=")[1];
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }

  let projectId;
  try {
    projectId = assertEmulatorOnly();
  } catch (err) {
    console.error(`\n  ABORTED: ${err.message}\n`);
    process.exit(1);
  }

  if (!DATASETS.includes(dataset)) {
    console.error(`\n  ABORTED: unknown dataset "${dataset}". Expected: ${DATASETS.join(", ")}\n`);
    process.exit(2);
  }

  console.log("");
  console.log("  Seeding Firestore emulator");
  console.log("  -------------------------");
  console.log(`  Target   : EMULATOR (${process.env.FIRESTORE_EMULATOR_HOST})`);
  console.log(`  Project  : ${projectId}`);
  console.log(`  Dataset  : ${dataset}`);
  console.log("");

  const written = await seedDataset(dataset);
  for (const [col, n] of Object.entries(written)) {
    console.log(`    ${col.padEnd(18)} ${n}`);
  }
  console.log("");
  console.log("  Done. Next: npm run audit:emulator");
  console.log("");
}

if (isMain()) {
  main().catch((err) => {
    console.error("\n  Seed failed:", err?.message || err);
    process.exit(1);
  });
}
