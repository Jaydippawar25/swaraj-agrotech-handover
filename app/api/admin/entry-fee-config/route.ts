import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { writeLoggedSettings } from "@/lib/money-settings-server";
import { validateEntryFeeInput } from "@/lib/entry-fee/config";
import { readEntryFeeConfig } from "@/lib/entry-fee/server";

export async function GET(req: NextRequest) {
  try {
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const config = await readEntryFeeConfig();
    return NextResponse.json({
      config,
      clientAmountRupees: Math.floor(config.clientAmountPaise / 100),
      adminAmountRupees: Math.floor(config.adminAmountPaise / 100),
    });
  } catch (error: unknown) {
    console.error("GET /api/admin/entry-fee-config error:", error);
    const message = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const body = await req.json();
    const validated = validateEntryFeeInput(body);

    if (!validated.ok || !validated.value) {
      return NextResponse.json({ error: "Validation failed", errors: validated.errors }, { status: 400 });
    }

    const nextConfig = validated.value;

    await db.runTransaction(async (t) => {
      await writeLoggedSettings(t, "entryFee", nextConfig as unknown as Record<string, unknown>, {
        byUid: caller.uid,
      });
    });

    return NextResponse.json({
      ok: true,
      config: nextConfig,
      clientAmountRupees: Math.floor(nextConfig.clientAmountPaise / 100),
      adminAmountRupees: Math.floor(nextConfig.adminAmountPaise / 100),
    });
  } catch (error: unknown) {
    console.error("POST /api/admin/entry-fee-config error:", error);
    const message = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
