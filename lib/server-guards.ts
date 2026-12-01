import { NextResponse } from "next/server";
import { auth, db } from "@/lib/firebase-admin";
import { getClockSkew } from "@/lib/clock-skew";

/**
 * Server-only shared invariants (M5.1a).
 *
 * The Firebase Admin SDK bypasses `firestore.rules` entirely, so every
 * invariant that matters has to be enforced here, in the API layer. This module
 * is the single place those invariants live so the routes cannot drift apart.
 *
 * See `docs/ARCHITECTURE.md` -> "Server-side invariants" (SI-1 ... SI-34).
 */

export const ALLOWED_ROLES = ["superadmin", "admin", "client"] as const;
export const INVITABLE_ROLES = ["client", "admin"] as const;
export const COMPANY_SPONSOR_NAME = "Swaraj Agrotech";

export type Role = (typeof ALLOWED_ROLES)[number];
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** The subset of a `users/{uid}` document the guards care about. */
export interface CallerProfile {
  uid: string;
  roles: Role[];
  status?: string;
  sponsorId?: string | null;
  name?: string;
  email?: string;
  [key: string]: unknown;
}

type Txn = FirebaseFirestore.Transaction;

export type CallerErrorCode = "ACCOUNT_SUSPENDED" | "FORBIDDEN" | "NO_PROFILE";

export class CallerError extends Error {
  code: CallerErrorCode;
  constructor(code: CallerErrorCode, message: string) {
    super(message);
    this.name = "CallerError";
    this.code = code;
  }
}

export type SponsorErrorCode =
  | "INVALID_SPONSOR_ID"
  | "SELF_SPONSOR"
  | "SPONSOR_NOT_FOUND"
  | "SPONSOR_NOT_CLIENT"
  | "NOT_ACTIVE"
  | "CYCLE"
  | "SPONSOR_CHAIN_CORRUPT"
  | "SPONSOR_CHAIN_TOO_DEEP";

export class SponsorError extends Error {
  code: SponsorErrorCode;
  constructor(code: SponsorErrorCode, message: string) {
    super(message);
    this.name = "SponsorError";
    this.code = code;
  }
}

/** Longest sponsor chain we are willing to walk before calling the data corrupt. */
const MAX_SPONSOR_WALK = 100;

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ALLOWED_ROLES as readonly string[]).includes(value);
}

export function isInvitableRole(value: unknown): value is InvitableRole {
  return typeof value === "string" && (INVITABLE_ROLES as readonly string[]).includes(value);
}

/** SI-4: a sponsor must hold the `client` role. */
export function isClientCapable(roles: unknown): boolean {
  return Array.isArray(roles) && roles.includes("client");
}

export function hasAnyRole(roles: unknown, wanted: readonly Role[]): boolean {
  return Array.isArray(roles) && wanted.some((r) => roles.includes(r));
}

/**
 * SI-1: validate a roles array. Must be an array of 1..3 known roles.
 * Duplicates are collapsed and the result is returned in a stable order.
 */
export function sanitizeRoles(
  input: unknown
): { ok: true; roles: Role[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) {
    return { ok: false, error: "roles must be an array" };
  }
  if (input.length === 0) {
    return { ok: false, error: "roles must contain at least one role" };
  }
  if (input.length > ALLOWED_ROLES.length) {
    return { ok: false, error: `roles must contain at most ${ALLOWED_ROLES.length} entries` };
  }
  for (const entry of input) {
    if (!isRole(entry)) {
      return {
        ok: false,
        error: `invalid role: ${JSON.stringify(entry)}. Allowed: ${ALLOWED_ROLES.join(", ")}`,
      };
    }
  }
  // Dedupe, then order by the canonical ALLOWED_ROLES order for stability.
  const unique = new Set(input as Role[]);
  const roles = ALLOWED_ROLES.filter((r) => unique.has(r));
  return { ok: true, roles };
}

/**
 * Verifies the bearer token, loads `users/{uid}` and (by default) requires an
 * active account. This is a **fast-fail pre-check** only; every security
 * sensitive mutation must additionally call `requireActiveCallerInTxn` as the
 * first read inside its transaction (SI-7).
 */
export async function loadCaller(
  request: Request,
  opts: { requireActive?: boolean } = {}
): Promise<
  | { ok: true; uid: string; profile: CallerProfile }
  | { ok: false; response: NextResponse }
> {
  await getClockSkew();
  const requireActive = opts.requireActive !== false;

  const authHeader = request.headers.get("Authorization") ?? request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  let uid: string;
  try {
    const decoded = await auth.verifyIdToken(authHeader.split("Bearer ")[1]);
    uid = decoded.uid;
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid token" }, { status: 401 }),
    };
  }

  let snap;
  try {
    snap = await db.collection("users").doc(uid).get();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("Firestore user lookup failed:", msg);
    if (/unauthenticated/i.test(msg) || /jwt/i.test(msg) || /oauth/i.test(msg)) {
      // Force clock re-sync and retry once
      try {
        const skew = await getClockSkew(true);
        if (Math.abs(skew) > 10000) {
          snap = await db.collection("users").doc(uid).get();
        }
      } catch {
        // Retry failed, fall through to error response
      }

      if (!snap) {
        return {
          ok: false,
          response: NextResponse.json(
            {
              error: "Authentication failed with Google Cloud: Windows system clock is out of sync. Please synchronize your Windows clock in Date & Time settings.",
              code: "CLOCK_SKEW",
            },
            { status: 500 }
          ),
        };
      }
    } else {
      throw err;
    }
  }
  if (!snap.exists) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Forbidden", code: "NO_PROFILE" }, { status: 403 }),
    };
  }

  const data = snap.data() ?? {};
  const profile: CallerProfile = { ...data, uid, roles: (data.roles as Role[]) ?? [] };

  if (requireActive && profile.status !== "active") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Account suspended", code: "ACCOUNT_SUSPENDED" },
        { status: 403 }
      ),
    };
  }

  return { ok: true, uid, profile };
}

/**
 * SI-7 (authoritative check). Re-reads the caller inside the transaction that
 * performs the write, so a suspension or demotion landing concurrently either
 * blocks this transaction or forces a retry that then aborts.
 *
 * MUST be the first `t.get` in the callback, and always before any write.
 */
export async function requireActiveCallerInTxn(
  t: Txn,
  uid: string,
  opts: { roles?: readonly Role[] } = {}
): Promise<CallerProfile> {
  const ref = db.collection("users").doc(uid);
  const snap = await t.get(ref);

  if (!snap.exists) {
    throw new CallerError("NO_PROFILE", "Forbidden");
  }

  const data = snap.data() ?? {};
  const profile: CallerProfile = { ...data, uid, roles: (data.roles as Role[]) ?? [] };

  // Fail closed: only the exact value "active" passes (plan A5).
  if (profile.status !== "active") {
    throw new CallerError("ACCOUNT_SUSPENDED", "Account suspended");
  }

  if (opts.roles && !hasAnyRole(profile.roles, opts.roles)) {
    throw new CallerError("FORBIDDEN", "Forbidden");
  }

  return profile;
}

/** Maps a CallerError onto the response shape the routes return. */
export function callerErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof CallerError)) return null;
  const status = error.code === "ACCOUNT_SUSPENDED" || error.code === "FORBIDDEN" ? 403 : 403;
  return NextResponse.json({ error: error.message, code: error.code }, { status });
}

/**
 * SI-4 + SI-5. Validates a proposed sponsor assignment inside a transaction:
 * the sponsor must exist, hold the `client` role, be active (v0.5.3 fix 4;
 * fail-closed, as for invites: `NOT_ACTIVE`), not be the user themselves, and
 * must not already sit below the user (which would close a cycle).
 *
 * Every read uses `t.get`, and the caller performs its update after this
 * returns, so reads still come before writes.
 *
 * `null` is always allowed — it is the repair path for breaking an existing cycle.
 */
export async function assertSponsorAssignable(
  t: Txn,
  targetUid: string,
  sponsorId: string | null
): Promise<void> {
  if (sponsorId === null) return;

  if (typeof sponsorId !== "string" || sponsorId.length === 0) {
    throw new SponsorError("INVALID_SPONSOR_ID", "sponsorId must be a non-empty string or null");
  }
  if (sponsorId === targetUid) {
    throw new SponsorError("SELF_SPONSOR", "A user cannot sponsor themselves");
  }

  const sponsorSnap = await t.get(db.collection("users").doc(sponsorId));
  if (!sponsorSnap.exists) {
    throw new SponsorError("SPONSOR_NOT_FOUND", "Sponsor does not exist");
  }
  if (!isClientCapable(sponsorSnap.data()?.roles)) {
    throw new SponsorError("SPONSOR_NOT_CLIENT", "Sponsor must hold the client role");
  }
  if (sponsorSnap.data()?.status !== "active") {
    throw new SponsorError("NOT_ACTIVE", "That sponsor's account isn't active.");
  }

  // Walk upward from the proposed sponsor. If we reach the target, the
  // assignment would close a cycle.
  const visited = new Set<string>([sponsorId]);
  let currentId: string | null = (sponsorSnap.data()?.sponsorId as string | null) ?? null;
  let hops = 0;

  while (currentId) {
    if (currentId === targetUid) {
      throw new SponsorError("CYCLE", "This sponsor assignment would create a cycle");
    }
    if (visited.has(currentId)) {
      throw new SponsorError(
        "SPONSOR_CHAIN_CORRUPT",
        "The proposed sponsor's own chain already contains a cycle"
      );
    }
    if (++hops > MAX_SPONSOR_WALK) {
      throw new SponsorError("SPONSOR_CHAIN_TOO_DEEP", "Sponsor chain is too deep to validate");
    }

    visited.add(currentId);
    const snap = await t.get(db.collection("users").doc(currentId));
    if (!snap.exists) return; // dangling sponsor above; nothing more to check
    currentId = (snap.data()?.sponsorId as string | null) ?? null;
  }
}

/** Maps a SponsorError onto a status code. CYCLE is a conflict, the rest are bad input. */
export function sponsorErrorStatus(code: SponsorErrorCode): number {
  return code === "CYCLE" ? 409 : 400;
}
