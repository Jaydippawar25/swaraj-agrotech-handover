import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import { writeLoggedSettings } from "@/lib/money-settings-server";

const NON_INTEGER_PERCENTAGE = {
  error: "Percentages must be whole numbers.",
  code: "NON_INTEGER_PERCENTAGE",
} as const;

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const body = await request.json();
    const { overallPercentage, distributions } = body;

    // Validation
    if (typeof overallPercentage !== 'number' || !Number.isFinite(overallPercentage) || overallPercentage < 0 || overallPercentage > 100) {
      return NextResponse.json({ error: "Invalid overallPercentage" }, { status: 400 });
    }
    // I-39: whole numbers only, so the engine's exact `=== 100` check is safe.
    if (!Number.isInteger(overallPercentage)) {
      return NextResponse.json(NON_INTEGER_PERCENTAGE, { status: 400 });
    }

    if (!distributions || typeof distributions !== "object") {
      return NextResponse.json({ error: "Invalid distributions" }, { status: 400 });
    }

    const lengths = ['length1', 'length2', 'length3', 'length4', 'length5'];
    for (let i = 0; i < lengths.length; i++) {
      const key = lengths[i];
      const dist = distributions[key];
      if (!Array.isArray(dist) || dist.length !== (i + 1)) {
        return NextResponse.json({ error: `Invalid distribution format for ${key}` }, { status: 400 });
      }

      let sum = 0;
      for (const val of dist) {
        if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
          return NextResponse.json({ error: `Invalid percentage value in ${key}` }, { status: 400 });
        }
        if (!Number.isInteger(val)) {
          return NextResponse.json(NON_INTEGER_PERCENTAGE, { status: 400 });
        }
        sum += val;
      }

      if (sum !== 100) {
        return NextResponse.json({ error: `${key} distribution does not total exactly 100% (was ${sum}%)` }, { status: 400 });
      }
    }

    // v0.5.3 fix 9: only the validated keys are stored; anything else in
    // `distributions` is dropped.
    const stored = {
      overallPercentage,
      distributions: {
        length1: distributions.length1,
        length2: distributions.length2,
        length3: distributions.length3,
        length4: distributions.length4,
        length5: distributions.length5,
      },
    };

    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

      // v0.5.3 fix 9 (SI-25): saved and logged in this transaction.
      await writeLoggedSettings(t, "commission", stored, { byUid: caller.uid });
    });

    return NextResponse.json({ success: true, message: "Commission configuration saved" });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("Save commission config error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
