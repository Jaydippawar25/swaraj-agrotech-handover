import { NextResponse } from "next/server";
import { loadCaller } from "@/lib/server-guards";
import { isWellFormedCursor } from "@/lib/lists/pagination";
import { namesOf } from "@/lib/lists/users-server";
import { BAND_IDS, percentToBp, shareToBp } from "@/lib/admin-pool/config";
import { addManualEntry, readPoolSettings, removeManualEntry, saveBands, saveRules } from "@/lib/admin-pool/special-admins-server";
import { NO_STORE, badRequest, errorResponse, forbidden } from "@/lib/ranks/http";

/**
 * M6.3 B1, M6.4 E4 — the Special admin pool's settings (superadmin; UX §2.6.3,
 * §2.6.4, §2.8), stored in the server-only `moneySettings/adminPool` and
 * logged (SI-25).
 *
 * GET  → `{ settings: { poolBp, minChainSalesPaise, bands, bandsConfirmed, manual: [{ uid, name, action, reason, at, by, byName }] } }`
 *        (10%, ₹1 and five bands of 20% each until something is saved).
 * POST, one of:
 * - `{ action: "rules", poolPercent, minChainSalesRupees }`: the pool's share
 *   of a year's net profit (up to 2 decimals, stored as bp) and the Special
 *   admin threshold on yearly chain sales (whole rupees ≥ 0);
 * - `{ action: "bands", bands: [{ id, name, minChainSalesRupees, sharePercent }] × 5 }`:
 *   the five bands; the shares must add up to exactly 100% (per-field errors);
 * - `{ action: "add", uid, entryAction: "include" | "exclude", reason }`;
 * - `{ action: "remove", uid, reason }`: the reason is required and logged
 *   (plan Rev 5).
 * Each write is one transaction that re-reads the caller first (SI-7).
 */

async function settingsView() {
  const settings = await readPoolSettings();
  const names = await namesOf([...settings.manual.map((m) => m.uid), ...settings.manual.map((m) => m.by)]);
  return {
    ...settings,
    manual: settings.manual.map((m) => ({ ...m, name: names.get(m.uid) ?? null, byName: names.get(m.by) ?? null })),
  };
}

export async function GET(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();
  try {
    return NextResponse.json({ settings: await settingsView() }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "GET /api/admin/admin-pool-config");
  }
}

/** Whole rupees ≥ 0 (commas allowed) → paise; for the sales rule, where 0 is allowed. */
function rulePaise(raw: unknown): number | null {
  const t = String(raw ?? "").trim().replace(/,/g, "");
  if (!/^\d{1,11}$/.test(t)) return null;
  return Number(t) * 100;
}

/** The page's five bands (rupees and percentages as typed) → paise and bp; the rest is `validateBands`'. */
function bandsFrom(raw: unknown):
  | { ok: true; bands: Array<{ id: unknown; name: unknown; minChainSalesPaise: number; allocationBp: number }> }
  | { ok: false; fieldErrors: Record<string, string> } {
  if (!Array.isArray(raw) || raw.length !== BAND_IDS.length) return { ok: false, fieldErrors: { bands: "There must be exactly 5 bands." } };
  const fieldErrors: Record<string, string> = {};
  const bands = raw.map((b: unknown, i) => {
    const r = b && typeof b === "object" ? (b as Record<string, unknown>) : {};
    const min = rulePaise(r.minChainSalesRupees);
    const share = shareToBp(String(r.sharePercent ?? ""));
    if (min === null) fieldErrors[`bands.${i}.minChainSalesPaise`] = "Enter whole rupees, 0 or more.";
    if (!share.ok) fieldErrors[`bands.${i}.allocationBp`] = share.error;
    return { id: r.id, name: r.name, minChainSalesPaise: min ?? 0, allocationBp: share.ok ? share.value : 0 };
  });
  return Object.keys(fieldErrors).length > 0 ? { ok: false, fieldErrors } : { ok: true, bands };
}

export async function POST(request: Request) {
  const caller = await loadCaller(request);
  if (!caller.ok) return caller.response;
  if (!caller.profile.roles.includes("superadmin")) return forbidden();

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return badRequest("INVALID_REQUEST", "Send the change as JSON.");
  }

  try {
    if (body.action === "rules") {
      const pool = percentToBp(String(body.poolPercent ?? ""));
      const sales = rulePaise(body.minChainSalesRupees);
      const fieldErrors: Record<string, string> = {};
      if (!pool.ok) fieldErrors.poolBp = pool.error;
      if (sales === null) fieldErrors.minChainSalesPaise = "Enter whole rupees, 0 or more.";
      if (!pool.ok || sales === null) return badRequest("INVALID_SETTINGS", "The pool rules have errors.", { fieldErrors });
      await saveRules({ poolBp: pool.value, minChainSalesPaise: sales }, caller.uid);
    } else if (body.action === "bands") {
      const parsed = bandsFrom(body.bands);
      if (!parsed.ok) return badRequest("INVALID_SETTINGS", "The bands have errors.", { fieldErrors: parsed.fieldErrors });
      await saveBands(parsed.bands, caller.uid);
    } else if (body.action === "add") {
      if (typeof body.uid !== "string" || !isWellFormedCursor(body.uid)) return badRequest("INVALID_UID", "Choose a person.");
      if (body.entryAction !== "include" && body.entryAction !== "exclude") {
        return badRequest("INVALID_REQUEST", "entryAction must be include or exclude.");
      }
      await addManualEntry(body.uid, body.entryAction, body.reason, caller.uid);
    } else if (body.action === "remove") {
      if (typeof body.uid !== "string" || !isWellFormedCursor(body.uid)) return badRequest("INVALID_UID", "Choose a person.");
      await removeManualEntry(body.uid, body.reason, caller.uid);
    } else {
      return badRequest("INVALID_REQUEST", "action must be rules, bands, add or remove.");
    }
    return NextResponse.json({ settings: await settingsView() }, { headers: NO_STORE });
  } catch (error: unknown) {
    return errorResponse(error, "POST /api/admin/admin-pool-config");
  }
}
