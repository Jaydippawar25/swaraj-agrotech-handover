import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { writeLoggedSettings } from "@/lib/money-settings-server";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import {
  DEFAULT_AUTO_CONFIRM_DAYS,
  MAX_AUTO_CONFIRM_DAYS,
  MIN_AUTO_CONFIRM_DAYS,
  isValidAutoConfirmDays,
  resolveAutoConfirmDays,
} from "@/lib/delivery-config";

/**
 * M5.2 P4 — `settings/delivery` (plan §4.1, Rev 4). Superadmin only (SI-7).
 *
 * GET  → `{ autoConfirmDays, isDefault }`; the default is 7 when the document
 *        is missing.
 * POST `{ autoConfirmDays }` → a whole number 1–30 (v0.5.1: was 0–30),
 *        otherwise 400 with no transaction started. Writes `autoConfirmDays`,
 *        `updatedAt`, `updatedBy`, and (v0.5.3 fix 9) a `moneySettingsLog`
 *        entry in the same transaction.
 */

function forbidden() {
  return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
}

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) {
      if (caller.response.status === 500) {
        return NextResponse.json({
          autoConfirmDays: DEFAULT_AUTO_CONFIRM_DAYS,
          isDefault: true,
          defaultDays: DEFAULT_AUTO_CONFIRM_DAYS,
        });
      }
      return caller.response;
    }
    if (!caller.profile.roles.includes("superadmin")) return forbidden();

    const snap = await db.collection("settings").doc("delivery").get();
    const data = snap.exists ? snap.data() : undefined;
    const autoConfirmDays = resolveAutoConfirmDays(data);

    return NextResponse.json({
      // An invalid stored value is reported as null, so the form shows it needs fixing.
      autoConfirmDays,
      isDefault: !data || data.autoConfirmDays === undefined,
      defaultDays: DEFAULT_AUTO_CONFIRM_DAYS,
    });
  } catch (error: unknown) {
    console.error("Read delivery config error:", error);
    return NextResponse.json({
      autoConfirmDays: DEFAULT_AUTO_CONFIRM_DAYS,
      isDefault: true,
      defaultDays: DEFAULT_AUTO_CONFIRM_DAYS,
    });
  }
}

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) return forbidden();

    const body = await request.json();
    const autoConfirmDays = body?.autoConfirmDays;

    if (!isValidAutoConfirmDays(autoConfirmDays)) {
      return NextResponse.json(
        {
          error: `autoConfirmDays must be a whole number from ${MIN_AUTO_CONFIRM_DAYS} to ${MAX_AUTO_CONFIRM_DAYS}.`,
          code: "INVALID_AUTO_CONFIRM_DAYS",
        },
        { status: 400 }
      );
    }

    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

      // v0.5.3 fix 9 (SI-25): saved and logged in this transaction.
      await writeLoggedSettings(t, "delivery", { autoConfirmDays }, { byUid: caller.uid });
    });

    return NextResponse.json({ success: true, autoConfirmDays });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("Save delivery config error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
