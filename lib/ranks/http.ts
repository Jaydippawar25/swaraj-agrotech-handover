import { NextResponse } from "next/server";
import { callerErrorResponse } from "@/lib/server-guards";
import { RankRefreshError } from "@/lib/ranks/refresh-server";
import { RewardError } from "@/lib/ranks/rewards-server";
import { PoolError } from "@/lib/admin-pool/special-admins-server";

/** M6.3 D3 — shared responses for the rank routes (and, from D6, the admin-pool routes). */

export const NO_STORE = { "Cache-Control": "private, no-store" };

export function forbidden(who = "Superadmin") {
  return NextResponse.json({ error: `Unauthorized. ${who} only.`, code: "FORBIDDEN" }, { status: 403, headers: NO_STORE });
}

export function badRequest(code: string, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, code, ...extra }, { status: 400, headers: NO_STORE });
}

/** Maps the known errors to their status; anything else is a 500 with its message (never a silent zero). */
export function errorResponse(error: unknown, where: string) {
  const caller = callerErrorResponse(error);
  if (caller) return caller;
  if (error instanceof RewardError || error instanceof RankRefreshError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status, headers: NO_STORE });
  }
  if (error instanceof PoolError) {
    return NextResponse.json(
      { error: error.message, code: error.code, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) },
      { status: error.status, headers: NO_STORE }
    );
  }
  console.error(`${where} failed:`, error);
  const message = error instanceof Error ? error.message : "Unknown error";
  return NextResponse.json({ error: message }, { status: 500, headers: NO_STORE });
}

/** A Firestore timestamp as an ISO string, or null. */
export function iso(v: unknown): string | null {
  const d = v && typeof (v as { toDate?: () => Date }).toDate === "function" ? (v as { toDate: () => Date }).toDate() : null;
  return d ? d.toISOString() : null;
}
