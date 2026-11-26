import { db, FieldValue } from "@/lib/firebase-admin";
import type { MoneySettingName } from "@/lib/types";

/**
 * M6.3 "Shared" — the superadmin's money settings and their change log (SI-25).
 *
 * `moneySettings/{name}` holds the rank steps (`ranks`, D3) and the Special
 * admin pool settings (`adminPool`, D6). Both collections are server-only (the
 * catch-all deny in `firestore.rules`), unlike `settings/*`, which every
 * signed-in user can read (plan F8): these settings name people and reasons.
 *
 * Every write also adds `moneySettingsLog/{auto}`
 * `{ setting, before, after, byUid, at, reason? }` in the same transaction,
 * so no change can happen without its record.
 */

export const MONEY_SETTINGS = "moneySettings";
export const MONEY_SETTINGS_LOG = "moneySettingsLog";
export const MONEY_SETTING_NAMES: readonly MoneySettingName[] = ["ranks", "adminPool"];

/** The bookkeeping fields on a settings document; kept out of the log's before/after. */
const BOOKKEEPING = ["updatedAt", "updatedBy"] as const;

export type MoneySettingsData = Record<string, unknown>;

function assertName(name: string): asserts name is MoneySettingName {
  if (!(MONEY_SETTING_NAMES as readonly string[]).includes(name)) {
    throw new Error(`Unknown money setting: ${name}`);
  }
}

function withoutBookkeeping(data: FirebaseFirestore.DocumentData | undefined): MoneySettingsData | null {
  if (!data) return null;
  const copy: MoneySettingsData = { ...data };
  for (const key of BOOKKEEPING) delete copy[key];
  return copy;
}

/** The stored settings without `updatedAt`/`updatedBy`, or null when none are saved yet. */
export async function readMoneySettings(name: MoneySettingName): Promise<MoneySettingsData | null> {
  assertName(name);
  const snap = await db.collection(MONEY_SETTINGS).doc(name).get();
  return snap.exists ? withoutBookkeeping(snap.data()) : null;
}

/**
 * Replaces `moneySettings/{name}` with `next` and logs the change, in the
 * caller's transaction.
 *
 * It **reads** the current document first (for `before`), so call it after the
 * caller's own reads and before any of the caller's writes, as Firestore
 * requires. The caller validates `next` and checks the caller (SI-7).
 *
 * `reason`, when given, must be 1–200 characters after trimming; the UI
 * requires it when a hand-list entry is removed (UX §2.6.4).
 */
export async function writeMoneySettings(
  t: FirebaseFirestore.Transaction,
  name: MoneySettingName,
  next: MoneySettingsData,
  { byUid, reason }: { byUid: string; reason?: string }
): Promise<{ before: MoneySettingsData | null }> {
  assertName(name);
  if (typeof byUid !== "string" || byUid.length === 0) {
    throw new Error("A money settings write needs the caller's uid.");
  }
  let trimmedReason: string | undefined;
  if (reason !== undefined) {
    trimmedReason = typeof reason === "string" ? reason.trim() : "";
    if (trimmedReason.length < 1 || trimmedReason.length > 200) {
      throw new Error("A reason must be 1 to 200 characters.");
    }
  }

  const ref = db.collection(MONEY_SETTINGS).doc(name);
  const current = await t.get(ref);
  const before = current.exists ? withoutBookkeeping(current.data()) : null;
  const after = withoutBookkeeping(next) ?? {};

  t.set(ref, { ...after, updatedAt: FieldValue.serverTimestamp(), updatedBy: byUid });
  t.set(db.collection(MONEY_SETTINGS_LOG).doc(), {
    setting: name,
    before,
    after,
    byUid,
    at: FieldValue.serverTimestamp(),
    ...(trimmedReason !== undefined ? { reason: trimmedReason } : {}),
  });

  return { before };
}

/**
 * v0.5.3 fix 9 (SI-25): the two money settings that live in `settings/*`
 * (readable by any signed-in user; they name no one), logged like the ones
 * above.
 */
export type LoggedSettingName = "commission" | "delivery" | "entryFee";

/**
 * Replaces `settings/{name}` with `next` (plus `updatedAt`/`updatedBy`, as the
 * routes always wrote it) and adds a `moneySettingsLog/{auto}` entry
 * `{ setting, before, after, byUid, at }`, the same shape as
 * `writeMoneySettings`, in the caller's transaction. It reads the current
 * document first (for `before`): call it after the caller's own reads and
 * before any of its writes. The caller validates `next` and checks the caller
 * (SI-7).
 */
export async function writeLoggedSettings(
  t: FirebaseFirestore.Transaction,
  name: LoggedSettingName,
  next: MoneySettingsData,
  { byUid }: { byUid: string }
): Promise<{ before: MoneySettingsData | null }> {
  if (name !== "commission" && name !== "delivery" && name !== "entryFee") {
    throw new Error(`Unknown logged setting: ${String(name)}`);
  }
  if (typeof byUid !== "string" || byUid.length === 0) {
    throw new Error("A settings write needs the caller's uid.");
  }

  const ref = db.collection("settings").doc(name);
  const current = await t.get(ref);
  const before = current.exists ? withoutBookkeeping(current.data()) : null;
  const after = withoutBookkeeping(next) ?? {};

  t.set(ref, { ...after, updatedAt: FieldValue.serverTimestamp(), updatedBy: byUid });
  t.set(db.collection(MONEY_SETTINGS_LOG).doc(), {
    setting: name,
    before,
    after,
    byUid,
    at: FieldValue.serverTimestamp(),
  });

  return { before };
}
