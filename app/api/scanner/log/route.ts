import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { loadCaller, callerErrorResponse } from "@/lib/server-guards";

export async function POST(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    if (!caller.profile.roles.includes("client")) {
      return NextResponse.json({ error: "Forbidden. Client role required." }, { status: 403 });
    }
    if (caller.profile.status !== "active") {
      return NextResponse.json({ error: "Account is suspended." }, { status: 403 });
    }

    const body = await request.json();
    const { classId, confidenceBp, modelVersion } = body ?? {};

    if (typeof classId !== "string" || classId.trim().length === 0 || classId.length > 80) {
      return NextResponse.json({ error: "Invalid classId" }, { status: 400 });
    }

    if (
      typeof confidenceBp !== "number" ||
      !Number.isInteger(confidenceBp) ||
      confidenceBp < 0 ||
      confidenceBp > 10000
    ) {
      return NextResponse.json(
        { error: "confidenceBp must be an integer between 0 and 10000" },
        { status: 400 }
      );
    }

    const safeModelVersion = typeof modelVersion === "string" && modelVersion.trim().length > 0
      ? modelVersion.slice(0, 40)
      : "crop-v1";

    const docRef = db.collection("cropScans").doc();
    await docRef.set({
      uid: caller.uid,
      classId: classId.trim(),
      confidenceBp,
      modelVersion: safeModelVersion,
      createdAt: FieldValue.serverTimestamp(),
    });

    return NextResponse.json({ success: true, id: docRef.id });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    console.error("POST /api/scanner/log error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
