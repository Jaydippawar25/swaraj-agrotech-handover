import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import {
  loadCaller,
  callerErrorResponse,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import { readScannerConfig, writeScannerConfig } from "@/lib/scanner/settings-server";

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }
    if (caller.profile.status !== "active") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    const config = await readScannerConfig();
    return NextResponse.json(config);
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("GET /api/admin/scanner/settings error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }
    if (caller.profile.status !== "active") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    const body = await request.json();
    const { enabled, minConfidenceBp, modelVersion } = body ?? {};

    if (typeof enabled !== "boolean") {
      return NextResponse.json({ error: "enabled must be a boolean" }, { status: 400 });
    }

    if (
      typeof minConfidenceBp !== "number" ||
      !Number.isInteger(minConfidenceBp) ||
      minConfidenceBp < 1000 ||
      minConfidenceBp > 10000
    ) {
      return NextResponse.json(
        { error: "minConfidenceBp must be an integer between 1000 and 10000 (10% to 100%)" },
        { status: 400 }
      );
    }

    const safeModelVersion = typeof modelVersion === "string" && modelVersion.trim().length > 0
      ? modelVersion.slice(0, 40)
      : "crop-v1";

    const updatedConfig = {
      enabled,
      minConfidenceBp,
      modelVersion: safeModelVersion,
    };

    await db.runTransaction(async (t) => {
      // SI-7: first read in the transaction
      await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });

      // Save and log change in transaction (SI-25 / SI-36)
      await writeScannerConfig(t, updatedConfig, { byUid: caller.uid });
    });

    return NextResponse.json({ success: true, message: "Scanner settings updated" });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("PUT /api/admin/scanner/settings error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
