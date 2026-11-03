/**
 * Server-side Scanner Configuration & Audit Log Manager (SI-25 & SI-36).
 *
 * Requirements:
 * - Reads `settings/scanner` with graceful fallback to defaults.
 * - Writes in transactions with `requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] })`.
 * - Records every change to `moneySettingsLog/{id}` with `{ setting: "scanner", before, after, byUid, at }`.
 */

import { db, FieldValue } from "@/lib/firebase-admin";
import type { ScannerConfig } from "./types";

export const SCANNER_SETTINGS_DOC = "scanner";
export const MONEY_SETTINGS_LOG = "moneySettingsLog";

export const DEFAULT_SCANNER_CONFIG: ScannerConfig = {
  enabled: true,
  minConfidenceBp: 7000,
  modelVersion: "crop-v1",
};

/**
 * Reads scanner settings from `settings/scanner`, defaulting if absent.
 */
export async function readScannerConfig(): Promise<ScannerConfig> {
  const snap = await db.collection("settings").doc(SCANNER_SETTINGS_DOC).get();
  if (!snap.exists) {
    return DEFAULT_SCANNER_CONFIG;
  }
  const data = snap.data();
  return {
    enabled: typeof data?.enabled === "boolean" ? data.enabled : true,
    minConfidenceBp: typeof data?.minConfidenceBp === "number" ? data.minConfidenceBp : 7000,
    modelVersion: typeof data?.modelVersion === "string" ? data.modelVersion : "crop-v1",
    updatedAt: data?.updatedAt?.toDate?.()?.toISOString?.() ?? (typeof data?.updatedAt === "string" ? data.updatedAt : null),
    updatedBy: data?.updatedBy ?? null,
  };
}

/**
 * Writes updated scanner settings and records audit log in the caller's transaction.
 */
export async function writeScannerConfig(
  t: FirebaseFirestore.Transaction,
  next: ScannerConfig,
  { byUid }: { byUid: string }
): Promise<{ before: Record<string, unknown> | null }> {
  if (typeof byUid !== "string" || byUid.length === 0) {
    throw new Error("A scanner settings write needs the caller's uid.");
  }

  const ref = db.collection("settings").doc(SCANNER_SETTINGS_DOC);
  const current = await t.get(ref);
  const beforeData = current.exists ? current.data() : null;
  const before = beforeData
    ? {
        enabled: beforeData.enabled,
        minConfidenceBp: beforeData.minConfidenceBp,
        modelVersion: beforeData.modelVersion,
      }
    : null;

  const toStore = {
    enabled: Boolean(next.enabled),
    minConfidenceBp: Number(next.minConfidenceBp),
    modelVersion: String(next.modelVersion || "crop-v1"),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: byUid,
  };

  t.set(ref, toStore);

  // Write audit log entry (SI-25 / SI-36)
  t.set(db.collection(MONEY_SETTINGS_LOG).doc(), {
    setting: "scanner",
    before,
    after: {
      enabled: toStore.enabled,
      minConfidenceBp: toStore.minConfidenceBp,
      modelVersion: toStore.modelVersion,
    },
    byUid,
    at: FieldValue.serverTimestamp(),
  });

  return { before };
}
