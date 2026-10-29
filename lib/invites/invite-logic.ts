/**
 * M6.1 B6c — client invite rules (plan §5.1 R8, SI-18). Pure: no Firebase, no
 * React, so the routes, the page and the tests share one copy.
 */

import { istDateOf } from "@/lib/reports/range";

/** At most this many open invites (pending and not expired) per client. */
export const INVITE_LIMIT = 20;
/** An invite expires this many days after it is created (as admin invites always have). */
export const INVITE_LIFETIME_DAYS = 7;

export type MyInviteStatus = "pending" | "consumed" | "expired";

/**
 * One row of `GET /api/me/invites`.
 *
 * Who joined (v0.5.2, owner decision 1a, amending M6.1): a consumed row names
 * the member who joined through it, **name only**, while that member is still
 * in the caller's team (their sponsor is the caller); a member who has since
 * moved to another sponsor is only flagged as moved. A row never carries the
 * member's id, email or phone.
 */
export interface MyInviteRow {
  token: string;
  status: MyInviteStatus;
  /** Epoch millis, or null on a malformed document. */
  expiresAt: number | null;
  consumedAt: number | null;
  /** `/invite/<token>`; the page puts the origin in front. */
  path: string;
  /** The joined member's trimmed name, while still in the caller's team; otherwise null. */
  joinedName: string | null;
  /** True when the joined member now has another sponsor. */
  joinedMoved: boolean;
}

export interface JoinedFields {
  joinedName: string | null;
  joinedMoved: boolean;
}

/** Pending and expired rows, a missing member, and the POST response's new row. */
export const NOT_JOINED: JoinedFields = { joinedName: null, joinedMoved: false };

/**
 * What a consumed row may say about the member who joined through it, from
 * that member's user document (`null` when it doesn't exist):
 * - still sponsored by the caller → their trimmed name (null if empty), not moved;
 * - sponsored by someone else (or no one) → no name, moved;
 * - missing → no name, not moved.
 */
export function joinedFieldsOf(member: { sponsorId?: unknown; name?: unknown } | null, callerUid: string): JoinedFields {
  if (member === null) return NOT_JOINED;
  if (member.sponsorId !== callerUid) return { joinedName: null, joinedMoved: true };
  const name = typeof member.name === "string" ? member.name.trim() : "";
  return { joinedName: name === "" ? null : name, joinedMoved: false };
}

/** The joined row's middle text: the name, "Moved to another team" or "A new member". */
export function joinedLabel(row: Pick<MyInviteRow, "joinedName" | "joinedMoved">): { text: string; kind: "name" | "moved" | "new" } {
  if (row.joinedMoved) return { text: "Moved to another team", kind: "moved" };
  if (row.joinedName) return { text: row.joinedName, kind: "name" };
  return { text: "A new member", kind: "new" };
}

/**
 * The status a client sees: `consumed` once used; `expired` when still pending
 * but past `expiresAt` (or with no valid `expiresAt`); otherwise `pending`.
 */
export function inviteStatusOf(status: unknown, expiresAtMillis: number | null, nowMillis: number): MyInviteStatus {
  if (status === "consumed") return "consumed";
  if (expiresAtMillis === null || expiresAtMillis <= nowMillis) return "expired";
  return "pending";
}

export function invitePath(token: string): string {
  return `/invite/${token}`;
}

/** The text handed to the share sheet. */
export function inviteShareText(link: string): string {
  return `Join my team on Swaraj Agrotech: ${link}`;
}

/** "3 of 20 open invites". */
export function openInvitesLabel(open: number, limit: number = INVITE_LIMIT): string {
  return `${open} of ${limit} open invites`;
}

export const INVITE_LIMIT_HELP = `You have ${INVITE_LIMIT} open invites. Revoke one or wait for one to be used or expire.`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "9 Oct 2026", in IST. */
export function inviteDateLabel(millis: number): string {
  const [y, m, d] = istDateOf(millis).split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** "Expires 9 Oct 2026" / "Joined 3 Oct 2026" / "Expired 9 Oct 2026". */
export function inviteWhenLabel(row: Pick<MyInviteRow, "status" | "expiresAt" | "consumedAt">): string {
  if (row.status === "consumed") return row.consumedAt !== null ? `Joined ${inviteDateLabel(row.consumedAt)}` : "Joined";
  if (row.expiresAt === null) return "Expired";
  return `${row.status === "expired" ? "Expired" : "Expires"} ${inviteDateLabel(row.expiresAt)}`;
}

export const INVITE_STATUS_LABEL: Record<MyInviteStatus, string> = {
  pending: "Pending",
  consumed: "Joined",
  expired: "Expired",
};
