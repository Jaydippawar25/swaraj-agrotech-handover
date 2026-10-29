import { db, FieldValue } from "@/lib/firebase-admin";
import { CallerError, requireActiveCallerInTxn } from "@/lib/server-guards";
import { creditWalletEntry } from "@/lib/wallet-server";

/**
 * M6.3 A6 — the rank reward queue's actions (superadmin).
 *
 * Every action is one transaction whose first read is the caller, re-read as
 * an active superadmin (SI-7). Money reaches a wallet only here, inside the
 * approving transaction, with the deterministic id
 * `wallet_txn_rank_{uid}_{stepId}` (SI-23).
 *
 * - **approve** (money only): the reward must be `pending`; the member must
 *   be active (a suspended member is refused until reinstated); the wallet is
 *   credited through `creditWalletEntry` with the rank name as its label.
 * - **handover** (gift only): the same checks, with an optional note.
 * - **reject**: any `pending` reward, a suspended member's included, with a
 *   reason the member sees. The unlock itself stays (earned once).
 * - **bulk**: approve or handover for 1–100 ids, each in its own transaction,
 *   with a per-item result.
 */

export const NOTE_MAX = 200;
export const REASON_MAX = 200;
export const BULK_MAX = 100;

export type RewardErrorCode =
  | "NOT_FOUND"
  | "NOT_PENDING"
  | "WRONG_TYPE"
  | "MEMBER_SUSPENDED"
  | "INVALID_NOTE"
  | "INVALID_REASON"
  | "INVALID_REWARD";

const STATUS: Record<RewardErrorCode, number> = {
  NOT_FOUND: 404,
  NOT_PENDING: 409,
  WRONG_TYPE: 400,
  MEMBER_SUSPENDED: 409,
  INVALID_NOTE: 400,
  INVALID_REASON: 400,
  INVALID_REWARD: 500,
};

export class RewardError extends Error {
  readonly status: number;
  constructor(readonly code: RewardErrorCode, message: string) {
    super(message);
    this.name = "RewardError";
    this.status = STATUS[code];
  }
}

const MESSAGES: Record<RewardErrorCode, string> = {
  NOT_FOUND: "That reward doesn't exist.",
  NOT_PENDING: "This reward was already handled.",
  WRONG_TYPE: "That action doesn't fit this reward's type.",
  MEMBER_SUSPENDED: "The member is suspended. Reactivate the member to approve.",
  INVALID_NOTE: `A note can be at most ${NOTE_MAX} characters.`,
  INVALID_REASON: `Give a reason of 1 to ${REASON_MAX} characters.`,
  INVALID_REWARD: "This reward's stored amount is not valid.",
};

const fail = (code: RewardErrorCode): never => {
  throw new RewardError(code, MESSAGES[code]);
};

/** A reward id is `{uid}_{stepId}`: a plain document id. */
export function isRewardId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.length <= 1500 && !id.includes("/");
}

function cleanNote(note: unknown): string | null {
  if (note === undefined || note === null) return null;
  if (typeof note !== "string") return fail("INVALID_NOTE");
  const trimmed = note.trim();
  if (trimmed.length > NOTE_MAX) fail("INVALID_NOTE");
  return trimmed.length > 0 ? trimmed : null;
}

function cleanReason(reason: unknown): string {
  const trimmed = typeof reason === "string" ? reason.trim() : "";
  if (trimmed.length < 1 || trimmed.length > REASON_MAX) fail("INVALID_REASON");
  return trimmed;
}

type RewardData = {
  uid: string;
  stepId: string;
  status: string;
  snapshot: { name: string; minMembers: number; reward: { type: string; amountPaise?: number; description?: string } };
};

/** The shared first reads: the caller (SI-7), then the reward. */
async function readPending(t: FirebaseFirestore.Transaction, id: string, callerUid: string) {
  await requireActiveCallerInTxn(t, callerUid, { roles: ["superadmin"] });
  const ref = db.collection("rankRewards").doc(id);
  const snap = await t.get(ref);
  if (!snap.exists) fail("NOT_FOUND");
  const reward = snap.data() as RewardData;
  if (reward.status !== "pending") fail("NOT_PENDING");
  return { ref, reward };
}

async function requireActiveMember(t: FirebaseFirestore.Transaction, uid: string) {
  const member = await t.get(db.collection("users").doc(uid));
  // Fail closed, as SI-7 does for callers: only the exact status "active" passes.
  if (!member.exists || member.data()?.status !== "active") fail("MEMBER_SUSPENDED");
}

/** Approve a money reward: credit the wallet and mark it credited. */
export async function approveReward(id: string, callerUid: string): Promise<{ id: string; walletTransactionId: string }> {
  if (!isRewardId(id)) fail("NOT_FOUND");
  return db.runTransaction(async (t) => {
    const { ref, reward } = await readPending(t, id, callerUid);
    if (reward.snapshot?.reward?.type !== "wallet") fail("WRONG_TYPE");
    const amountPaise = reward.snapshot.reward.amountPaise;
    if (typeof amountPaise !== "number" || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) fail("INVALID_REWARD");
    await requireActiveMember(t, reward.uid);

    const walletTransactionId = `wallet_txn_rank_${reward.uid}_${reward.stepId}`;
    const credit = await creditWalletEntry(t, db, {
      id: walletTransactionId,
      userId: reward.uid,
      type: "rank_reward",
      amountPaise: amountPaise as number,
      referenceId: id,
      label: reward.snapshot.name,
    });

    // Writes, after every read.
    credit?.();
    t.update(ref, {
      status: "credited",
      walletTransactionId,
      decidedAt: FieldValue.serverTimestamp(),
      decidedBy: callerUid,
    });
    return { id, walletTransactionId };
  });
}

/** Mark a gift as handed over, with an optional note. */
export async function handOverReward(id: string, callerUid: string, note?: unknown): Promise<{ id: string }> {
  if (!isRewardId(id)) fail("NOT_FOUND");
  const cleaned = cleanNote(note);
  return db.runTransaction(async (t) => {
    const { ref, reward } = await readPending(t, id, callerUid);
    if (reward.snapshot?.reward?.type !== "gift") fail("WRONG_TYPE");
    await requireActiveMember(t, reward.uid);
    t.update(ref, {
      status: "handed_over",
      ...(cleaned ? { note: cleaned } : {}),
      decidedAt: FieldValue.serverTimestamp(),
      decidedBy: callerUid,
    });
    return { id };
  });
}

/** Don't approve a reward, with a reason the member sees. Allowed for a suspended member. */
export async function rejectReward(id: string, callerUid: string, reason: unknown): Promise<{ id: string }> {
  if (!isRewardId(id)) fail("NOT_FOUND");
  const cleaned = cleanReason(reason);
  return db.runTransaction(async (t) => {
    const { ref } = await readPending(t, id, callerUid);
    t.update(ref, {
      status: "rejected",
      reason: cleaned,
      decidedAt: FieldValue.serverTimestamp(),
      decidedBy: callerUid,
    });
    return { id };
  });
}

export type BulkAction = "approve" | "handover";
export type BulkItemResult = { id: string; ok: true } | { id: string; ok: false; code: string };

/**
 * Approve or hand over each id in its own transaction. One item's failure never
 * stops the rest; a caller who loses the superadmin role mid-run is refused
 * on every remaining item by the in-transaction check.
 */
export async function bulkRewards(
  action: BulkAction,
  ids: readonly string[],
  callerUid: string,
  note?: unknown
): Promise<BulkItemResult[]> {
  const results: BulkItemResult[] = [];
  for (const id of ids) {
    try {
      if (action === "approve") await approveReward(id, callerUid);
      else await handOverReward(id, callerUid, note);
      results.push({ id, ok: true });
    } catch (error: unknown) {
      if (error instanceof RewardError || error instanceof CallerError) {
        results.push({ id, ok: false, code: error.code });
      } else {
        console.error(`Bulk ${action} failed for reward ${id}:`, error);
        results.push({ id, ok: false, code: "FAILED" });
      }
    }
  }
  return results;
}

/** Validates a bulk request body's ids: 1–100 distinct reward ids. */
export function parseBulkIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > BULK_MAX) return null;
  if (!raw.every(isRewardId)) return null;
  const unique = [...new Set(raw as string[])];
  return unique.length === raw.length ? unique : null;
}
