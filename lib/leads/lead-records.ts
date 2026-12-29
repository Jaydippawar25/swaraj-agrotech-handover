/**
 * Pure validation, normalization, filtering, and summary helpers for the
 * standalone internal Lead Source & Sales Record page.
 */

export const DEFAULT_LEAD_SOURCES = [
  "IndiaMART",
  "Instagram",
  "YouTube",
  "Facebook",
] as const;

export const MAX_CUSTOM_SOURCES = 40;
export const MAX_SOURCE_NAME_LEN = 40;

export const LEAD_TIME_RANGES = [
  { key: "last_month", label: "Last Month", days: 30 },
  { key: "last_quarter", label: "Last Quarter", days: 90 },
  { key: "last_year", label: "Last Year", days: 365 },
  { key: "all_time", label: "All Time", days: null },
] as const;

export type LeadTimeRange = (typeof LEAD_TIME_RANGES)[number]["key"];

export interface LeadRecord {
  id: string;
  source: string;
  name: string;
  phone: string;
  pincode: string;
  purchaseAmount: number;
  /** Date string in YYYY-MM-DD format for clean display & editing. */
  leadDate: string;
  /** Epoch ms representing leadDate (00:00:00 local/UTC anchor) for sorting & time filters. */
  leadDateMs: number;
  createdAtMs: number;
  updatedAtMs: number;
  createdByName?: string;
}

export interface LeadRecordInput {
  source: string;
  name: string;
  phone: string;
  pincode: string;
  purchaseAmount: number;
  leadDate: string;
  leadDateMs: number;
}

export function normalizeSourceName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ");
}

export function isDefaultSource(name: string): boolean {
  const lower = name.toLowerCase();
  return DEFAULT_LEAD_SOURCES.some((s) => s.toLowerCase() === lower);
}

export function validateSourceName(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  const value = normalizeSourceName(raw);
  if (!value) {
    return { ok: false, error: "Enter a lead source name." };
  }
  if (value.length > MAX_SOURCE_NAME_LEN) {
    return { ok: false, error: `Source name must be ${MAX_SOURCE_NAME_LEN} characters or fewer.` };
  }
  if (value.toLowerCase() === "all") {
    return { ok: false, error: '"All" is reserved for viewing every source.' };
  }
  return { ok: true, value };
}

export function sanitizeStoredSources(raw: unknown): string[] {
  const seen = new Set<string>(DEFAULT_LEAD_SOURCES.map((s) => s.toLowerCase()));
  const custom: string[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const name = normalizeSourceName(item);
      if (!name || name.length > MAX_SOURCE_NAME_LEN) continue;
      const key = name.toLowerCase();
      if (key === "all" || seen.has(key)) continue;
      seen.add(key);
      custom.push(name);
      if (custom.length >= MAX_CUSTOM_SOURCES) break;
    }
  }
  return [...DEFAULT_LEAD_SOURCES, ...custom];
}

export function mergeLeadSource(
  current: readonly string[],
  name: string
): { next: string[]; added: boolean; canonical: string } {
  const clean = normalizeSourceName(name);
  const existing = current.find((s) => s.toLowerCase() === clean.toLowerCase());
  if (existing) {
    return { next: [...current], added: false, canonical: existing };
  }
  const customCount = current.filter((s) => !isDefaultSource(s)).length;
  if (customCount >= MAX_CUSTOM_SOURCES) {
    return { next: [...current], added: false, canonical: clean };
  }
  return { next: [...current, clean], added: true, canonical: clean };
}

export function removeLeadSource(
  current: readonly string[],
  name: string
): { next: string[]; removed: boolean; isDefault: boolean } {
  const clean = normalizeSourceName(name);
  if (isDefaultSource(clean)) {
    return { next: [...current], removed: false, isDefault: true };
  }
  const lower = clean.toLowerCase();
  const next = current.filter((s) => s.toLowerCase() !== lower);
  return { next, removed: next.length !== current.length, isDefault: false };
}

export function todayDateString(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseDateToMs(dateStr: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 6, 30, 0));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt.getTime();
}

export function validateLeadRecordPayload(
  body: unknown,
  fallbackNowMs = Date.now()
): { ok: true; value: LeadRecordInput } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "Invalid request payload." };
  }
  const raw = body as Record<string, unknown>;

  const sourceRes = validateSourceName(raw.source);
  if (!sourceRes.ok) return sourceRes;

  const name = typeof raw.name === "string" ? raw.name.trim().replace(/\s+/g, " ") : "";
  if (!name) {
    return { ok: false, error: "Enter customer name." };
  }
  if (name.length > 100) {
    return { ok: false, error: "Name must be 100 characters or fewer." };
  }

  const phone = typeof raw.phone === "string" ? raw.phone.trim() : "";
  const digits = phone.replace(/\D/g, "");
  if (!phone || digits.length < 7 || digits.length > 15) {
    return { ok: false, error: "Enter a valid phone number." };
  }
  if (phone.length > 20) {
    return { ok: false, error: "Phone number is too long." };
  }

  const pincode = typeof raw.pincode === "string" ? raw.pincode.trim() : "";
  if (pincode && !/^\d{4,10}$/.test(pincode)) {
    return { ok: false, error: "Pincode must contain 4 to 10 digits." };
  }

  let purchaseAmount = 0;
  if (raw.purchaseAmount !== undefined && raw.purchaseAmount !== null && raw.purchaseAmount !== "") {
    const parsedAmt =
      typeof raw.purchaseAmount === "number"
        ? raw.purchaseAmount
        : Number(String(raw.purchaseAmount).replace(/,/g, "").trim());
    if (!Number.isFinite(parsedAmt) || parsedAmt < 0 || parsedAmt > 99999999) {
      return { ok: false, error: "Enter a valid purchase amount (0 or higher)." };
    }
    purchaseAmount = Math.round(parsedAmt * 100) / 100;
  }

  const rawDate = typeof raw.leadDate === "string" ? raw.leadDate.trim() : "";
  const leadDate = rawDate || todayDateString(fallbackNowMs);
  const leadDateMs = parseDateToMs(leadDate);
  if (leadDateMs === null) {
    return { ok: false, error: "Enter a valid date (YYYY-MM-DD)." };
  }

  return {
    ok: true,
    value: {
      source: sourceRes.value,
      name,
      phone,
      pincode,
      purchaseAmount,
      leadDate,
      leadDateMs,
    },
  };
}

export function rangeCutoffMs(range: LeadTimeRange, nowMs = Date.now()): number | null {
  const def = LEAD_TIME_RANGES.find((r) => r.key === range);
  if (!def || def.days === null) return null;
  return nowMs - def.days * 24 * 60 * 60 * 1000;
}

export function filterLeadRecords(
  records: readonly LeadRecord[],
  opts: { source: string; range: LeadTimeRange; search?: string; nowMs?: number }
): LeadRecord[] {
  const cutoff = rangeCutoffMs(opts.range, opts.nowMs);
  const sourceLower = opts.source.toLowerCase();
  const q = (opts.search ?? "").trim().toLowerCase();

  return records.filter((r) => {
    if (sourceLower !== "all" && r.source.toLowerCase() !== sourceLower) return false;
    if (cutoff !== null && r.leadDateMs < cutoff) return false;
    if (q) {
      const hay = `${r.name} ${r.phone} ${r.pincode} ${r.source}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function summarizeLeadRecords(records: readonly LeadRecord[]) {
  let totalRevenue = 0;
  let buyersCount = 0;
  for (const r of records) {
    if (r.purchaseAmount > 0) {
      buyersCount += 1;
      totalRevenue += r.purchaseAmount;
    }
  }
  return {
    totalLeads: records.length,
    buyersCount,
    pendingCount: records.length - buyersCount,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
  };
}

export function channelBreakdown(records: readonly LeadRecord[], sources: readonly string[]) {
  const map = new Map<string, { source: string; leads: number; buyers: number; revenue: number }>();
  for (const s of sources) {
    map.set(s.toLowerCase(), { source: s, leads: 0, buyers: 0, revenue: 0 });
  }
  for (const r of records) {
    const key = r.source.toLowerCase();
    const cur = map.get(key) ?? { source: r.source, leads: 0, buyers: 0, revenue: 0 };
    cur.leads += 1;
    if (r.purchaseAmount > 0) {
      cur.buyers += 1;
      cur.revenue = Math.round((cur.revenue + r.purchaseAmount) * 100) / 100;
    }
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.revenue - a.revenue || b.leads - a.leads);
}
