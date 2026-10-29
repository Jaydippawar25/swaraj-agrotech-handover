import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { namesOf } from "@/lib/lists/users-server";
import { listSpecialAdmins } from "@/lib/admin-pool/special-admins-server";
import { NO_STORE, errorResponse, forbidden } from "@/lib/ranks/http";

/**
 * GET /api/admin/admin-pool/special-admins — who is a Special admin now
 * (superadmin; plan B2, UX §2.6.2 and the Users "Special admins" toggle §2.5).
 *
 * Computed live, never stored. `specialAdmins`: each with this financial
 * year's `chainSalesPaise` (from `teamStats`, M6.4 E4), `bandId`, `bandName`
 * and `why` ("rule" or "manual"), plus the Users list's row fields (`roles`,
 * `status`, `sponsorId`, `sponsorName`, …). `excluded`: the people kept out by
 * hand who would otherwise be candidates, with the reason. `fy`: the year the
 * figures are for. More than 200 → 422.
 */
export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  try {
    const { fy, settings, eligible, excluded } = await listSpecialAdmins();
    const bandName = new Map(settings.bands.map((b) => [b.id, b.name]));
    const uids = [...eligible.map((a) => a.uid), ...excluded.map((a) => a.uid)];
    const users = new Map<string, FirebaseFirestore.DocumentData>();
    if (uids.length > 0) {
      const snaps = await db.getAll(...uids.map((u) => db.collection("users").doc(u)));
      for (const s of snaps) if (s.exists) users.set(s.id, s.data() ?? {});
    }
    const sponsors = await namesOf(
      [...users.values()].map((u) => u.sponsorId).filter((id): id is string => typeof id === "string" && id.length > 0)
    );
    const row = (uid: string) => {
      const u = users.get(uid) ?? {};
      return {
        ...u,
        uid,
        sponsorName: typeof u.sponsorId === "string" ? (sponsors.get(u.sponsorId) ?? null) : null,
      };
    };
    return NextResponse.json(
      {
        fy,
        specialAdmins: eligible.map((a) => ({
          ...row(a.uid),
          name: a.name,
          email: a.email,
          chainSalesPaise: a.chainSalesPaise,
          bandId: a.bandId,
          bandName: bandName.get(a.bandId) ?? a.bandId,
          why: a.why,
        })),
        excluded: excluded.map((a) => ({ ...row(a.uid), name: a.name, email: a.email, chainSalesPaise: a.chainSalesPaise, reason: a.reason })),
      },
      { headers: NO_STORE }
    );
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/admin-pool/special-admins");
  }
}
