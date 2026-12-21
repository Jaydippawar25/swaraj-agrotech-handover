import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { generatePendingCommissionsForOrders } from "@/lib/commission-server";
import type { CommissionConfig } from "@/lib/types";
import { findOffer, itemSizeAndPack } from "@/lib/catalogue/sizes";
import {
  callerErrorResponse,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import {
  isMockPaymentEnabled,
  resolveRazorpayConfig,
  verifyRazorpaySignature,
} from "@/lib/razorpay-server";

/** SI-9: an order is never marked paid without a valid commission configuration. */
class CheckoutError extends Error {
  code: "COMMISSION_CONFIG_MISSING" | "COMMISSION_CONFIG_INVALID";
  constructor(code: "COMMISSION_CONFIG_MISSING" | "COMMISSION_CONFIG_INVALID") {
    super(code);
    this.name = "CheckoutError";
    this.code = code;
  }
}

/**
 * v0.5.1 fixes 3 and 7: a refusal this route words itself, sent to the buyer as
 * written. Any other error is unknown and gets a generic message (the detail is
 * logged on the server only).
 */
class VerifyRefusal extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.name = "VerifyRefusal";
    this.status = status;
    this.code = code;
  }
}

const isPaymentDetail = (value: unknown) => typeof value === "string" && value !== "";

export async function POST(request: Request) {
  try {
    // Fast-fail pre-check. The authoritative check is inside the transaction (SI-7).
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    const uid = caller.uid;

    const body = await request.json();
    const { purchaseId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = body;

    // v0.5.1 fix 7: all three payment details, as strings, before anything else.
    if (![razorpayOrderId, razorpayPaymentId, razorpaySignature].every(isPaymentDetail)) {
      return NextResponse.json({ error: "Missing payment details" }, { status: 400 });
    }

    if (!purchaseId) {
      return NextResponse.json({ error: "Missing purchaseId" }, { status: 400 });
    }

    // PRODUCTION / MOCK PAYMENT BOUNDARY
    const isProduction = process.env.NODE_ENV === "production";
    const isMockEnabled = process.env.NEXT_PUBLIC_ENABLE_MOCK_PAYMENT === "true";

    // Mock payment is explicitly forbidden in production
    if (isProduction && isMockEnabled) {
      console.error("CRITICAL: Mock payment flag is ignored in production environment.");
    }

    const isMockMode = isMockPaymentEnabled();
    let settlementBankSnapshot: Record<string, unknown> | null = null;

    if (isMockMode) {
      // Mock payment verification
      if (!razorpayPaymentId?.startsWith("pay_") && !razorpayPaymentId?.startsWith("mock_pay_")) {
        return NextResponse.json({ error: "Invalid mock payment ID" }, { status: 400 });
      }
    } else {
      const rzpConfig = await resolveRazorpayConfig();
      if (!rzpConfig) {
        return NextResponse.json(
          { error: "Payment gateway is not configured." },
          { status: 503 }
        );
      }
      const validSig = verifyRazorpaySignature({
        orderId: razorpayOrderId,
        paymentId: razorpayPaymentId,
        signature: razorpaySignature,
        secret: rzpConfig.keySecret,
      });
      if (!validSig) {
        return NextResponse.json(
          { error: "Invalid payment signature." },
          { status: 400 }
        );
      }
      settlementBankSnapshot = rzpConfig.settlementBank as Record<string, unknown> | null;
    }

    // Start a Firestore Transaction for Stock Deduction & Status Update
    // The transaction's return value is unused here: every effect is a write
    // inside it. Renaming or dropping the binding would change emitted code,
    // which Q3 forbids in this file.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- see above
    const result = await db.runTransaction(async (t: FirebaseFirestore.Transaction) => {
      // SI-7: first read in the transaction, before any write.
      await requireActiveCallerInTxn(t, uid);

      const purchaseRef = db.collection("purchases").doc(purchaseId);
      const purchaseDoc = await t.get(purchaseRef);
      
      if (!purchaseDoc.exists) {
        throw new VerifyRefusal("Purchase not found");
      }
      
      const pData = purchaseDoc.data()!;
      if (pData.buyerId !== uid) {
        throw new VerifyRefusal("Unauthorized purchase");
      }
      if (pData.status === "paid") {
        throw new VerifyRefusal("Purchase already paid");
      }
      if (pData.status === "failed") {
        throw new VerifyRefusal("Purchase already failed");
      }
      
      // Ensure the payment matches the expected intent
      if (razorpayOrderId && pData.razorpayOrderId !== razorpayOrderId) {
        throw new VerifyRefusal("Payment identifier mismatch");
      }

      // Fetch all Orders for this purchase
      const ordersSnap = await t.get(db.collection("orders").where("purchaseId", "==", purchaseId));
      if (ordersSnap.empty) {
        throw new VerifyRefusal("No orders found for this purchase");
      }

      // v0.5.1 fix 3: every order must still be pending. One cancelled (or
      // otherwise changed) since checkout refuses the whole payment, before any
      // other read and any write: no stock, commission or status changes.
      if (ordersSnap.docs.some((orderDoc: FirebaseFirestore.QueryDocumentSnapshot) => orderDoc.data().status !== "pending")) {
        throw new VerifyRefusal(
          "Part of this order changed before payment. Please check out again.",
          409,
          "PURCHASE_CHANGED"
        );
      }

      // v0.7.0 (SI-29 amended, SI-35): each order's private commission record,
      // read right after the orders and before any write. A record that exists
      // but doesn't belong to this order is the generic refusal (nothing written);
      // its base is checked by the commission helper. An order without one was
      // placed before v0.7.0 and keeps its old base.
      const privateBases = new Map<string, unknown>();
      for (const orderDoc of ordersSnap.docs) {
        const baseDoc = await t.get(db.collection("orderCommissionBases").doc(orderDoc.id));
        if (!baseDoc.exists) continue;
        const record = baseDoc.data()!;
        if (record.orderId !== orderDoc.id || record.purchaseId !== purchaseId) {
          throw new Error(`Order ${orderDoc.id} has an invalid commission record`);
        }
        privateBases.set(orderDoc.id, record.commissionBasePaise);
      }

      // Collect all required ProductListings to check stock.
      // M6.4 E3a (plan §2.3, SI-30): stock is per offer (listing and size), in
      // packs; every item's pack size is kept to re-check against the offer.
      // An item from before M6.4 (no sizeId) is the `standard` size, pack 1.
      const listingRefsMap = new Map<string, {
        ref: FirebaseFirestore.DocumentReference,
        offers: Map<string, { packsNeeded: number, packSizes: Set<number> }>
      }>();
      ordersSnap.forEach((orderDoc: FirebaseFirestore.QueryDocumentSnapshot) => {
        const orderData = orderDoc.data();
        orderData.items.forEach((item: FirebaseFirestore.DocumentData) => {
          const listingId = `${item.productId}_${orderData.sellerId}`;
          if (!listingRefsMap.has(listingId)) {
            listingRefsMap.set(listingId, {
              ref: db.collection("productListings").doc(listingId),
              offers: new Map()
            });
          }
          const { sizeId, packSize } = itemSizeAndPack(item);
          const offers = listingRefsMap.get(listingId)!.offers;
          if (!offers.has(sizeId)) offers.set(sizeId, { packsNeeded: 0, packSizes: new Set() });
          offers.get(sizeId)!.packsNeeded += item.qty;
          offers.get(sizeId)!.packSizes.add(packSize);
        });
      });

      // Read all listings
      const listingsData = new Map<string, FirebaseFirestore.DocumentData>();
      for (const [listingId, meta] of listingRefsMap.entries()) {
        const docSnap = await t.get(meta.ref);
        if (!docSnap.exists) {
          throw new VerifyRefusal(`Listing ${listingId} no longer exists`);
        }
        listingsData.set(listingId, docSnap.data()!);
      }

      // Verify sufficient stock, per offer. An offer that is gone, paused, or
      // whose pack size isn't every item's (the seller changed it after
      // checkout) refuses the payment like a changed order: 409, nothing written.
      for (const [listingId, meta] of listingRefsMap.entries()) {
        const lData = listingsData.get(listingId)!;
        if (!lData.active) {
          throw new VerifyRefusal(`Listing ${listingId} is no longer active`);
        }
        for (const [sizeId, need] of meta.offers.entries()) {
          const offer = findOffer(lData, sizeId);
          if (!offer || offer.active !== true || need.packSizes.size !== 1 || !need.packSizes.has(offer.packSize)) {
            throw new VerifyRefusal(
              "Part of this order changed before payment. Please check out again.",
              409,
              "PURCHASE_CHANGED"
            );
          }
          const available = offer.availablePacks || 0;
          if (available < need.packsNeeded) {
            throw new VerifyRefusal(`Insufficient stock for listing ${listingId}. Available: ${available}, Required: ${need.packsNeeded}`);
          }
        }
      }

      // Read Commission Configuration and Generate Pending Commissions.
      // SI-9: fail closed. Marking an order paid without generating its
      // commissions would silently lose money for the whole sponsor chain, so a
      // missing or malformed config aborts the transaction instead: no stock is
      // deducted, the purchase stays `pending` and no order is marked paid.
      const configDoc = await t.get(db.collection('settings').doc('commission'));
      if (!configDoc.exists) {
        throw new CheckoutError("COMMISSION_CONFIG_MISSING");
      }

      const commissionSnapshot = configDoc.data() as CommissionConfig;
      const validDistributions =
        commissionSnapshot?.distributions &&
        [1, 2, 3, 4, 5].every((n) => Array.isArray((commissionSnapshot.distributions as Record<string, number[]>)[`length${n}`]));

      if (typeof commissionSnapshot?.overallPercentage !== "number" || !validDistributions) {
        throw new CheckoutError("COMMISSION_CONFIG_INVALID");
      }

      const ordersForCommission: FirebaseFirestore.DocumentData[] = [];
      ordersSnap.forEach((orderDoc: FirebaseFirestore.QueryDocumentSnapshot) => {
        ordersForCommission.push({
          id: orderDoc.id,
          ...orderDoc.data()
        });
      });
      // This helper performs the necessary transaction.get() calls to resolve chains
      const commissionWrites: { ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData }[] = await generatePendingCommissionsForOrders(t, ordersForCommission, commissionSnapshot, privateBases);

      // All good! Deduct stock, mark purchase paid, mark orders paid
      for (const [listingId, meta] of listingRefsMap.entries()) {
        const lData = listingsData.get(listingId)!;
        const packs: Record<string, number> = {};
        for (const [sizeId, need] of meta.offers.entries()) {
          packs[`offers.${sizeId}.availablePacks`] = findOffer(lData, sizeId)!.availablePacks - need.packsNeeded;
        }
        t.update(meta.ref, {
          ...packs,
          updatedAt: FieldValue.serverTimestamp()
        });
      }

      // Execute Commission Writes
      for (const cw of commissionWrites) {
        t.set(cw.ref, cw.data);
      }

      t.update(purchaseRef, {
        status: "paid",
        razorpayPaymentId,
        razorpaySignature,
        ...(settlementBankSnapshot ? { settlementBankSnapshot } : {}),
        updatedAt: FieldValue.serverTimestamp()
      });

      // Update order statuses and attach snapshot
      ordersSnap.forEach((orderDoc: FirebaseFirestore.QueryDocumentSnapshot) => {
        const updates: FirebaseFirestore.DocumentData = {
          status: "paid",
          updatedAt: FieldValue.serverTimestamp(),
          commissionSnapshot
        };
        t.update(orderDoc.ref, updates);
      });

      return "success";
    });

    return NextResponse.json({ success: true, message: "Payment verified and stock deducted" });

  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    if (error instanceof CheckoutError) {
      // Nothing was written: the transaction aborted before any write.
      console.error("Payment verification blocked:", error.code);
      return NextResponse.json(
        { error: "Checkout is temporarily unavailable", code: error.code },
        { status: 503 }
      );
    }
    if (error instanceof VerifyRefusal) {
      // Nothing was written: every refusal is thrown before the first write.
      return NextResponse.json(
        error.code ? { error: error.message, code: error.code } : { error: error.message },
        { status: error.status }
      );
    }
    // v0.5.1 fix 7: an unknown error is logged here and never sent to the client.
    console.error("Payment verification error:", error);
    // If it was a stock error, in a real system we would initiate a refund here via Razorpay API
    return NextResponse.json({ error: "Payment could not be verified." }, { status: 400 });
  }
}
