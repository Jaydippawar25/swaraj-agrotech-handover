import { NextResponse } from "next/server";
import { NO_STORE } from "@/lib/ranks/http";

/**
 * M6.3 Part B's monthly runs, retired in M6.4 E4 (plan §2.4.5; Q27).
 *
 * `adminPoolRuns/*` are kept read-only: never changed or deleted, their wallet
 * credits stand, and `GET` still lists and shows them. Saving, previewing,
 * approving or discarding a month is refused with 410
 * `MONTHLY_POOL_RETIRED`, after the superadmin check, before any read. The
 * yearly pool is `years-server.ts`; the settings and the Special admins are
 * `special-admins-server.ts`.
 */

export const MONTHLY_POOL_RETIRED = "MONTHLY_POOL_RETIRED";
export const MONTHLY_POOL_RETIRED_MESSAGE = "Monthly pool runs were replaced by the yearly pool in M6.4.";

export function monthlyPoolRetired() {
  return NextResponse.json({ error: MONTHLY_POOL_RETIRED_MESSAGE, code: MONTHLY_POOL_RETIRED }, { status: 410, headers: NO_STORE });
}
