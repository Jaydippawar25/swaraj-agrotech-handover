import { NextResponse } from "next/server";
import { db, FieldValue } from "@/lib/firebase-admin";
import { callerErrorResponse, loadCaller, requireActiveCallerInTxn } from "@/lib/server-guards";
import {
  mergeLeadSource,
  sanitizeStoredSources,
  todayDateString,
  validateLeadRecordPayload,
  type LeadRecord,
} from "@/lib/leads/lead-records";

const SOURCES_DOC = "leadSources";

function toMs(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val && typeof val === "object" && "toMillis" in val && typeof (val as { toMillis: () => number }).toMillis === "function") {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

export function mapLeadDoc(id: string, data: Record<string, unknown>): LeadRecord {
  const createdAtMs = toMs(data.createdAt);
  const updatedAtMs = toMs(data.updatedAt) || createdAtMs;
  const leadDateMs = typeof data.leadDateMs === "number" && Number.isFinite(data.leadDateMs)
    ? data.leadDateMs
    : createdAtMs || Date.now();
  const leadDate = typeof data.leadDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.leadDate)
    ? data.leadDate
    : todayDateString(leadDateMs);

  return {
    id,
    source: typeof data.source === "string" ? data.source : "Other",
    name: typeof data.name === "string" ? data.name : "",
    phone: typeof data.phone === "string" ? data.phone : "",
    pincode: typeof data.pincode === "string" ? data.pincode : "",
    purchaseAmount: typeof data.purchaseAmount === "number" && Number.isFinite(data.purchaseAmount) ? data.purchaseAmount : 0,
    leadDate,
    leadDateMs,
    createdAtMs,
    updatedAtMs,
    createdByName: typeof data.createdByName === "string" ? data.createdByName : undefined,
  };
}

export async function GET(request: Request) {
  try {
    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const [sourcesSnap, recordsSnap] = await Promise.all([
      db.collection("settings").doc(SOURCES_DOC).get(),
      db.collection("leadRecords").get(),
    ]);

    const sources = sourcesSnap.exists
      ? sanitizeStoredSources(sourcesSnap.data()?.sources)
      : sanitizeStoredSources([]);

    const records = recordsSnap.docs
      .map((d) => mapLeadDoc(d.id, d.data()))
      .sort((a, b) => b.leadDateMs - a.leadDateMs || b.createdAtMs - a.createdAtMs);

    return NextResponse.json({ sources, records });
  } catch (error: unknown) {
    console.error("GET /api/admin/leads error:", error);
    return NextResponse.json({ error: "Couldn't load lead records." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const parsed = validateLeadRecordPayload(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const caller = await loadCaller(request);
    if (!caller.ok) return caller.response;
    if (!caller.profile.roles.includes("superadmin")) {
      return NextResponse.json({ error: "Forbidden. Superadmin role required." }, { status: 403 });
    }

    const sourcesRef = db.collection("settings").doc(SOURCES_DOC);
    const recordRef = db.collection("leadRecords").doc();

    const { nextSources, canonicalSource } = await db.runTransaction(async (t) => {
      const profile = await requireActiveCallerInTxn(t, caller.uid, { roles: ["superadmin"] });
      const sourcesSnap = await t.get(sourcesRef);
      const currentSources = sourcesSnap.exists
        ? sanitizeStoredSources(sourcesSnap.data()?.sources)
        : sanitizeStoredSources([]);
      const merged = mergeLeadSource(currentSources, parsed.value.source);

      if (!sourcesSnap.exists || merged.added) {
        t.set(sourcesRef, {
          sources: merged.next,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
      }

      t.set(recordRef, {
        ...parsed.value,
        source: merged.canonical,
        createdBy: caller.uid,
        createdByName: profile.name || "Swaraj Agrotech",
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
      });

      return { nextSources: merged.next, canonicalSource: merged.canonical };
    });

    const created = await recordRef.get();
    return NextResponse.json(
      {
        record: mapLeadDoc(created.id, { ...(created.data() ?? {}), source: canonicalSource }),
        sources: nextSources,
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const guardResp = callerErrorResponse(error);
    if (guardResp) return guardResp;
    console.error("POST /api/admin/leads error:", error);
    return NextResponse.json({ error: "Couldn't save lead record." }, { status: 500 });
  }
}
