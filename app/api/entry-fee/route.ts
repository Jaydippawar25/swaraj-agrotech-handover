import { NextResponse } from "next/server";
import { readEntryFeeConfig } from "@/lib/entry-fee/server";

export async function GET() {
  try {
    const config = await readEntryFeeConfig();
    return NextResponse.json(
      {
        clientAmountPaise: config.clientAmountPaise,
        adminAmountPaise: config.adminAmountPaise,
        clientAmountRupees: Math.floor(config.clientAmountPaise / 100),
        adminAmountRupees: Math.floor(config.adminAmountPaise / 100),
        enabled: config.enabled,
        welcomeNote: config.welcomeNote,
        perks: config.perks,
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60",
        },
      }
    );
  } catch (error: unknown) {
    console.error("GET /api/entry-fee error:", error);
    const message = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
