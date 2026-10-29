/**
 * M5.2 P4 — auto-confirm settings and dates (plan §4.1).
 *
 * Pure: no Firebase, no React, no imports, so the server (release-due,
 * delivery-config) and the seller's screen compute the same dates.
 *
 * `settings/delivery` holds `{ autoConfirmDays }`: a whole number of days,
 * 1–30, after which a shipped order the buyer never confirmed may be released
 * by an admin's "Release due deliveries" run. v0.5.1 (owner decision 2): the
 * minimum is 1, so an order is never due the moment it ships; a stored 0 is
 * now invalid, and release-due refuses until a valid value is saved.
 */

export const DEFAULT_AUTO_CONFIRM_DAYS = 7;
export const MIN_AUTO_CONFIRM_DAYS = 1;
export const MAX_AUTO_CONFIRM_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidAutoConfirmDays(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= MIN_AUTO_CONFIRM_DAYS &&
    (value as number) <= MAX_AUTO_CONFIRM_DAYS
  );
}

/**
 * The configured number of days: the default when the document (or the field)
 * is missing, and `null` when it holds something invalid — which the server
 * treats as a reason to refuse, not to guess.
 */
export function resolveAutoConfirmDays(data: { autoConfirmDays?: unknown } | undefined | null): number | null {
  if (!data || data.autoConfirmDays === undefined) return DEFAULT_AUTO_CONFIRM_DAYS;
  return isValidAutoConfirmDays(data.autoConfirmDays) ? data.autoConfirmDays : null;
}

/** Milliseconds from a Firestore Timestamp, a Date, an ISO string or a number; else null. */
export function millisOf(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.getTime();
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : ms;
  }
  const ts = value as { toMillis?: () => number };
  return typeof ts.toMillis === "function" ? ts.toMillis() : null;
}

/** An order shipped before M5.2 has no `shippedAt`; its `updatedAt` stands in. */
export function usesUpdatedAtFallback(order: { shippedAt?: unknown }): boolean {
  return order.shippedAt == null;
}

/** When the order shipped: `shippedAt`, or `updatedAt` for an order from before M5.2. */
export function shippedAtMillis(order: { shippedAt?: unknown; updatedAt?: unknown }): number | null {
  return usesUpdatedAtFallback(order) ? millisOf(order.updatedAt) : millisOf(order.shippedAt);
}

/** `now − days × 24h`. An order that shipped at or before this is due. */
export function autoConfirmCutoffMillis(nowMillis: number, days: number): number {
  return nowMillis - days * DAY_MS;
}

/** When a shipped order becomes due for auto-confirm, or null if it has no usable date. */
export function autoConfirmAtMillis(
  order: { shippedAt?: unknown; updatedAt?: unknown },
  days: number
): number | null {
  const shipped = shippedAtMillis(order);
  return shipped === null ? null : shipped + days * DAY_MS;
}

/** Whether a shipped order is past the cutoff. An order with no usable date is never due. */
export function isDueForAutoConfirm(
  order: { shippedAt?: unknown; updatedAt?: unknown },
  cutoffMillis: number
): boolean {
  const shipped = shippedAtMillis(order);
  return shipped !== null && shipped <= cutoffMillis;
}
