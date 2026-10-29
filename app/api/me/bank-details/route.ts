import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import {
  callerErrorResponse,
  isClientCapable,
  loadCaller,
  requireActiveCallerInTxn,
} from "@/lib/server-guards";
import type { BankDetailsView } from "@/lib/types";

/**
 * The owner's own bank details (M5.1b, plan §7.2 — decisions Q3 and Q5).
 *
 * `bankAccounts/{uid}` is a **server-only** collection: `firestore.rules` denies
 * every client read and write, so this route is the only way in or out.
 *
 * The rule that governs this whole file: **the full account number never leaves
 * the server.** It is stored, it is used to derive `last4`, and that is all. No
 * response, no log line and no payout document ever contains it (Q5). Payouts
 * carry only the masked snapshot written by `POST /api/payouts/request`.
 *
 * `confirmAccountNumber` is a request-only field. It is validated here — the
 * client-side check is a convenience, this one is what counts — and is never
 * stored or echoed back.
 */

/** Accepted account-number length range, per plan §7.2. */
const ACCOUNT_MIN = 9;
const ACCOUNT_MAX = 18;
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

interface StoredBankAccount {
  uid: string;
  holderName: string;
  /** Server-only. Never returned. */
  accountNumber: string;
  last4: string;
  ifsc: string;
  bankName: string | null;
  createdAt: unknown;
  updatedAt: unknown;
}

/** Millis from a Firestore timestamp, or null when it has not resolved yet. */
function toMillis(value: unknown): number | null {
  const ts = value as { toMillis?: () => number } | undefined;
  return typeof ts?.toMillis === "function" ? ts.toMillis() : null;
}

/** The only projection of a stored bank account that may be sent to a client. */
function maskedView(data: Partial<StoredBankAccount>): BankDetailsView {
  return {
    holderName: typeof data.holderName === "string" ? data.holderName : "",
    last4: typeof data.last4 === "string" ? data.last4 : "",
    ifsc: typeof data.ifsc === "string" ? data.ifsc : "",
    bankName: typeof data.bankName === "string" ? data.bankName : null,
    updatedAt: toMillis(data.updatedAt),
  };
}

const forbidden = () =>
  NextResponse.json(
    { error: "Bank details are only available to client accounts.", code: "FORBIDDEN" },
    { status: 403 }
  );

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;

    // Bank details exist to receive payouts, which only client accounts can request.
    if (!isClientCapable(caller.profile.roles)) return forbidden();

    const snap = await db.collection("bankAccounts").doc(caller.uid).get();
    if (!snap.exists) {
      return NextResponse.json({ bankDetails: null });
    }

    return NextResponse.json({ bankDetails: maskedView(snap.data() ?? {}) });
  } catch (error: unknown) {
    // Never include the request body in a log line here — it carries the
    // account number on the PUT path and this handler shares the shape.
    console.error("GET /api/me/bank-details failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Could not load bank details." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!isClientCapable(caller.profile.roles)) return forbidden();

    const uid = caller.uid;

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json(
        { error: "Invalid request body.", code: "INVALID_BANK_DETAILS" },
        { status: 400 }
      );
    }

    // ---- Validation, in the order of plan §7.2, entirely before the ---------
    // transaction, so a rejected request performs no reads and no writes.

    const holderNameRaw = body.holderName;
    const accountNumberRaw = body.accountNumber;
    const confirmRaw = body.confirmAccountNumber;
    const ifscRaw = body.ifsc;
    const bankNameRaw = body.bankName;

    if (
      typeof holderNameRaw !== "string" ||
      typeof accountNumberRaw !== "string" ||
      typeof confirmRaw !== "string" ||
      typeof ifscRaw !== "string"
    ) {
      return NextResponse.json(
        {
          error: "Account holder name, account number, confirmation and IFSC are all required.",
          code: "INVALID_BANK_DETAILS",
        },
        { status: 400 }
      );
    }

    const holderName = holderNameRaw.trim();
    if (holderName.length < 2 || holderName.length > 100) {
      return NextResponse.json(
        { error: "Account holder name must be 2 to 100 characters.", code: "INVALID_BANK_DETAILS" },
        { status: 400 }
      );
    }

    const accountNumber = accountNumberRaw.trim();
    if (!/^\d+$/.test(accountNumber) || accountNumber.length < ACCOUNT_MIN || accountNumber.length > ACCOUNT_MAX) {
      return NextResponse.json(
        {
          error: `Account number must be ${ACCOUNT_MIN} to ${ACCOUNT_MAX} digits.`,
          code: "INVALID_ACCOUNT_NUMBER",
        },
        { status: 400 }
      );
    }

    // The confirmation is checked **here**, on the server. The form checks it as
    // the user types, but that is a convenience: a mismatched pair must never
    // reach the database whatever the client does.
    if (confirmRaw.trim() !== accountNumber) {
      return NextResponse.json(
        { error: "Account numbers do not match.", code: "ACCOUNT_NUMBER_MISMATCH" },
        { status: 400 }
      );
    }

    const ifsc = ifscRaw.trim().toUpperCase();
    if (!IFSC_PATTERN.test(ifsc)) {
      return NextResponse.json(
        { error: "Enter a valid IFSC, for example HDFC0001234.", code: "INVALID_IFSC" },
        { status: 400 }
      );
    }

    let bankName: string | null = null;
    if (bankNameRaw !== undefined && bankNameRaw !== null && bankNameRaw !== "") {
      if (typeof bankNameRaw !== "string" || bankNameRaw.trim().length > 80) {
        return NextResponse.json(
          { error: "Bank name must be 80 characters or fewer.", code: "INVALID_BANK_NAME" },
          { status: 400 }
        );
      }
      bankName = bankNameRaw.trim() || null;
    }

    const last4 = accountNumber.slice(-4);

    await db.runTransaction(async (t) => {
      // SI-7: the caller is the first read in the transaction, before any write,
      // so a suspension or a role change landing concurrently blocks this write.
      await requireActiveCallerInTxn(t, uid, { roles: ["client"] });

      const ref = db.collection("bankAccounts").doc(uid);
      const existing = await t.get(ref);

      // A full replace, not a merge: "Change" re-enters every field, so a stale
      // value from a previous account can never survive underneath the new one.
      // `createdAt` is the one thing carried over.
      t.set(ref, {
        uid,
        holderName,
        accountNumber,
        last4,
        ifsc,
        bankName,
        createdAt: existing.exists ? existing.data()?.createdAt : FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    // Masked view only. `updatedAt` is null because a server timestamp resolves
    // on read, not on write; the page re-fetches through GET after saving.
    return NextResponse.json({
      bankDetails: { holderName, last4, ifsc, bankName, updatedAt: null } satisfies BankDetailsView,
    });
  } catch (error: unknown) {
    const mapped = callerErrorResponse(error);
    if (mapped) return mapped;
    // Log the message only. The request body holds an account number, and a
    // stack dump of the parsed object would put it in the log (Q5).
    console.error("PUT /api/me/bank-details failed:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Could not save bank details." }, { status: 500 });
  }
}
