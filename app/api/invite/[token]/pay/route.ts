import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { readEntryFeeConfig } from "@/lib/entry-fee/server";
import { resolveEntryAmount } from "@/lib/entry-fee/config";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    if (!token) {
      return NextResponse.json({ error: "Missing token" }, { status: 400 });
    }

    const body = await req.json();
    const { uid, paymentMethod, transactionRef } = body;

    if (!uid || typeof uid !== "string") {
      return NextResponse.json({ error: "Missing user ID (uid)" }, { status: 400 });
    }

    // 1. Fetch invite
    const inviteDoc = await db.collection("invites").doc(token).get();
    if (!inviteDoc.exists) {
      return NextResponse.json({ error: "Invite not found" }, { status: 404 });
    }

    const inviteData = inviteDoc.data();
    const role = (inviteData?.role === "admin" ? "admin" : "client") as "client" | "admin";

    // 2. Fetch current entry fee configuration
    const config = await readEntryFeeConfig();
    const resolved = resolveEntryAmount(config, role);

    const paymentId = `ep_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const refNumber = transactionRef || `SWAR_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    const paymentRecord = {
      id: paymentId,
      inviteToken: token,
      uid,
      role,
      amountPaise: resolved.paise,
      amountRupees: resolved.rupees,
      paymentMethod: paymentMethod || "simulated",
      transactionRef: refNumber,
      status: "completed",
      sponsorId: inviteData?.sponsorId ?? null,
      sponsorName: inviteData?.sponsorName ?? "",
      createdAt: FieldValue.serverTimestamp(),
    };

    // 3. Batch or write payment record & update user
    const batch = db.batch();
    batch.set(db.collection("entryPayments").doc(paymentId), paymentRecord);
    
    // Update user profile with entry fee completion
    const userRef = db.collection("users").doc(uid);
    batch.update(userRef, {
      entryFeePaid: true,
      entryAmountPaise: resolved.paise,
      entryPaymentRef: refNumber,
      hasPurchased: true, // Counts as qualifying onboarding purchase for organization
      updatedAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();

    return NextResponse.json({
      ok: true,
      paymentId,
      transactionRef: refNumber,
      amountRupees: resolved.rupees,
      role,
      status: "completed",
    });
  } catch (error: unknown) {
    console.error("POST /api/invite/[token]/pay error:", error);
    const message = error instanceof Error ? error.message : "Internal error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
