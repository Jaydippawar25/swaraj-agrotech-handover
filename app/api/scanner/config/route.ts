import { NextResponse } from "next/server";
import { loadCaller, callerErrorResponse } from "@/lib/server-guards";
import { readScannerConfig } from "@/lib/scanner/settings-server";

export const SUPPORTED_CROPS = [
  "apple",
  "blueberry",
  "cherry",
  "corn",
  "grape",
  "orange",
  "peach",
  "bell_pepper",
  "potato",
  "raspberry",
  "soybean",
  "squash",
  "strawberry",
  "tomato",
] as const;

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    // Caller must have client role and active status
    if (!caller.profile.roles.includes("client")) {
      return NextResponse.json({ error: "Forbidden. Client role required." }, { status: 403 });
    }
    if (caller.profile.status !== "active") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    const config = await readScannerConfig();

    return NextResponse.json({
      enabled: config.enabled,
      minConfidenceBp: config.minConfidenceBp,
      modelVersion: config.modelVersion,
      supportedCrops: SUPPORTED_CROPS,
    });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("GET /api/scanner/config error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
