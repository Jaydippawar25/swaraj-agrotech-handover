/**
 * M6.1 B6c — server helpers shared by the admin and client invite routes
 * (plan §5.1 R8, SI-18). Server-only.
 *
 * `inviteDocument` is the one place the invite shape is built, so a client
 * invite and an admin client invite cannot drift apart: the `users` create
 * rule and `app/invite/[token]` read exactly these fields.
 */

import crypto from "crypto";
import { db, Timestamp } from "@/lib/firebase-admin";
import { isClientCapable, type InvitableRole } from "@/lib/server-guards";
import { isWellFormedCursor } from "@/lib/lists/pagination";
import { INVITE_LIFETIME_DAYS } from "./invite-logic";

type Txn = FirebaseFirestore.Transaction;

/** A 32-hex-character token (16 random bytes), the invite's document id. */
export function newInviteToken(): string {
  return crypto.randomBytes(16).toString("hex");
}

/** Now + 7 days, computed as the admin route always has. */
export function inviteExpiryDate(): Date {
  const expiresAtDate = new Date();
  expiresAtDate.setDate(expiresAtDate.getDate() + INVITE_LIFETIME_DAYS);
  return expiresAtDate;
}

/** The invite document, field for field as admin invites have always had it. */
export function inviteDocument(input: {
  token: string;
  sponsorId: string | null;
  sponsorName: string;
  createdBy: string;
  expiresAt: Date;
  role: InvitableRole;
}) {
  return {
    token: input.token,
    sponsorId: input.sponsorId,
    sponsorName: input.sponsorName,
    createdBy: input.createdBy,
    status: "pending",
    expiresAt: Timestamp.fromDate(input.expiresAt),
    role: input.role,
  };
}

/** A person's display name for `sponsorName`: name, else email (as admin invites do). */
export function sponsorDisplayName(profile: { name?: unknown; email?: unknown }): string {
  return (typeof profile.name === "string" && profile.name) || (typeof profile.email === "string" && profile.email) || "Sponsor";
}

/**
 * A client's own invites (D66, plan Rev 10): created by them **and** with them
 * as sponsor. An invite an admin + client account made for another sponsor (or
 * an admin invite, which has none) belongs on `/admin/invites` only.
 */
export function myInvitesQuery(uid: string) {
  return db.collection("invites").where("createdBy", "==", uid).where("sponsorId", "==", uid);
}

/** True when an invite document is one of `uid`'s own (the same rule as `myInvitesQuery`). */
export function isMyInvite(data: { createdBy?: unknown; sponsorId?: unknown }, uid: string): boolean {
  return data.createdBy === uid && data.sponsorId === uid;
}

/**
 * A client's open invites: their own (above), pending, not yet expired. Index:
 * `invites (createdBy, sponsorId, status, expiresAt)`.
 */
export function openInvitesQuery(uid: string, nowMillis: number) {
  return myInvitesQuery(uid)
    .where("status", "==", "pending")
    .where("expiresAt", ">", Timestamp.fromMillis(nowMillis));
}

export type InviteSponsorReason = "MALFORMED" | "ADMIN_INVITE" | "NOT_FOUND" | "NOT_CLIENT" | "NOT_ACTIVE";

const SPONSOR_MESSAGES: Record<InviteSponsorReason, string> = {
  MALFORMED: "sponsorId must be a user id.",
  ADMIN_INVITE: "Admin invites have no sponsor.",
  NOT_FOUND: "That sponsor doesn't exist.",
  NOT_CLIENT: "A sponsor must be a client.",
  NOT_ACTIVE: "That sponsor's account isn't active.",
};

export class InviteSponsorError extends Error {
  reason: InviteSponsorReason;
  constructor(reason: InviteSponsorReason) {
    super(SPONSOR_MESSAGES[reason]);
    this.name = "InviteSponsorError";
    this.reason = reason;
  }
}

/** A well-formed user id, or throws `MALFORMED`. Run before the transaction. */
export function assertSponsorIdShape(sponsorId: unknown): asserts sponsorId is string {
  if (typeof sponsorId !== "string" || !isWellFormedCursor(sponsorId)) throw new InviteSponsorError("MALFORMED");
}

/**
 * The sponsor an admin chose for a client invite (R8, option C), read inside
 * the create transaction after the caller: it must exist, hold the client role
 * (SI-4) and be active. The invitee does not exist yet, so the cycle walk in
 * `assertSponsorAssignable` has nothing to check, and that guard does not look
 * at `status`; hence this small check of its own.
 */
export async function readChosenSponsorInTxn(t: Txn, sponsorId: string): Promise<{ uid: string; name: string }> {
  const snap = await t.get(db.collection("users").doc(sponsorId));
  if (!snap.exists) throw new InviteSponsorError("NOT_FOUND");
  const data = snap.data() ?? {};
  if (!isClientCapable(data.roles)) throw new InviteSponsorError("NOT_CLIENT");
  if (data.status !== "active") throw new InviteSponsorError("NOT_ACTIVE");
  return { uid: sponsorId, name: sponsorDisplayName(data) };
}

export function inviteSponsorErrorBody(error: InviteSponsorError) {
  return { error: error.message, code: "INVALID_SPONSOR", reason: error.reason };
}
