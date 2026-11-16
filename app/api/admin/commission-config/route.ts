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

const DEFAULT_DISTRIBUTIONS = {
  length1: [100],
  length2: [60, 40],
  length3: [50, 30, 20],
  length4: [40, 30, 20, 10],
  length5: [40, 25, 20, 10, 5],
};

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const docSnap = await db.collection("settings").doc("commission").get();
    if (!docSnap.exists) {
      return NextResponse.json({
        model: "model1",
        directPercentage: 10,
        chainBonusPercentage: 10,
        chainDepth: 5,
        initialDirectLimit: 30,
        completedLegsRequired: 10,
        slotsUnlockedPerMilestone: 10,
        overallPercentage: 20,
        distributions: DEFAULT_DISTRIBUTIONS,
      });
    }

    const data = docSnap.data();
    return NextResponse.json({
      model: data?.model || "model1",
      directPercentage: typeof data?.directPercentage === "number" ? data.directPercentage : 10,
      chainBonusPercentage: typeof data?.chainBonusPercentage === "number" ? data.chainBonusPercentage : 10,
      chainDepth: typeof data?.chainDepth === "number" ? data.chainDepth : 5,
      initialDirectLimit: typeof data?.initialDirectLimit === "number" ? data.initialDirectLimit : 30,
      completedLegsRequired: typeof data?.completedLegsRequired === "number" ? data.completedLegsRequired : 10,
      slotsUnlockedPerMilestone: typeof data?.slotsUnlockedPerMilestone === "number" ? data.slotsUnlockedPerMilestone : 10,
      overallPercentage: typeof data?.overallPercentage === "number" ? data.overallPercentage : 20,
      distributions: data?.distributions || DEFAULT_DISTRIBUTIONS,
    });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const body = await request.json();
    const {
      model = "model1",
      directPercentage = 10,
      chainBonusPercentage = 10,
      chainDepth = 5,
      initialDirectLimit = 30,
      completedLegsRequired = 10,
      slotsUnlockedPerMilestone = 10,
      overallPercentage = 20,
      distributions = DEFAULT_DISTRIBUTIONS,
    } = body;

    // Model validation
    if (model !== "model1" && model !== "legacy") {
      return NextResponse.json({ error: "Invalid model. Must be 'model1' or 'legacy'." }, { status: 400 });
    }

    // Direct percentage validation
    if (typeof directPercentage !== "number" || !Number.isFinite(directPercentage) || directPercentage < 0 || directPercentage > 100) {
      return NextResponse.json({ error: "Invalid directPercentage" }, { status: 400 });
    }
    if (!Number.isInteger(directPercentage)) {
      return NextResponse.json(NON_INTEGER_PERCENTAGE, { status: 400 });
    }

    // Chain bonus percentage validation
    if (typeof chainBonusPercentage !== "number" || !Number.isFinite(chainBonusPercentage) || chainBonusPercentage < 0 || chainBonusPercentage > 100) {
      return NextResponse.json({ error: "Invalid chainBonusPercentage" }, { status: 400 });
    }
    if (!Number.isInteger(chainBonusPercentage)) {
      return NextResponse.json(NON_INTEGER_PERCENTAGE, { status: 400 });
    }

    // Chain depth validation
    if (typeof chainDepth !== "number" || !Number.isFinite(chainDepth) || chainDepth < 1 || chainDepth > 10 || !Number.isInteger(chainDepth)) {
      return NextResponse.json({ error: "Invalid chainDepth. Must be an integer between 1 and 10." }, { status: 400 });
    }

    // Direct capacity and milestone validations
    if (typeof initialDirectLimit !== "number" || !Number.isFinite(initialDirectLimit) || initialDirectLimit < 1 || initialDirectLimit > 1000 || !Number.isInteger(initialDirectLimit)) {
      return NextResponse.json({ error: "Invalid initialDirectLimit. Must be an integer between 1 and 1000." }, { status: 400 });
    }
    if (typeof completedLegsRequired !== "number" || !Number.isFinite(completedLegsRequired) || completedLegsRequired < 1 || completedLegsRequired > 100 || !Number.isInteger(completedLegsRequired)) {
      return NextResponse.json({ error: "Invalid completedLegsRequired. Must be an integer between 1 and 100." }, { status: 400 });
    }
    if (typeof slotsUnlockedPerMilestone !== "number" || !Number.isFinite(slotsUnlockedPerMilestone) || slotsUnlockedPerMilestone < 1 || slotsUnlockedPerMilestone > 100 || !Number.isInteger(slotsUnlockedPerMilestone)) {
      return NextResponse.json({ error: "Invalid slotsUnlockedPerMilestone. Must be an integer between 1 and 100." }, { status: 400 });
    }

    // Overall percentage Validation
    if (typeof overallPercentage !== 'number' || !Number.isFinite(overallPercentage) || overallPercentage < 0 || overallPercentage > 100) {
      return NextResponse.json({ error: "Invalid overallPercentage" }, { status: 400 });
    }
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

    // Stored settings with Model 1 and legacy distributions
    const stored = {
      model,
      directPercentage,
      chainBonusPercentage,
      chainDepth,
      initialDirectLimit,
      completedLegsRequired,
      slotsUnlockedPerMilestone,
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
