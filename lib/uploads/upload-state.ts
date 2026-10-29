/**
 * M6.2 CR-1 — the image field's upload state, as pure functions (UX spec
 * §2.2.2, §2.2.3, §6). No React and no DOM, so it is unit-tested directly in
 * `tests/m62.upload-state.test.ts`; `components/uploads/useImageUpload.ts`
 * drives it.
 *
 * States: idle → checking → preparing → uploading(progress) → done(url), or
 * error(reason), or cancelled. Every message is the exact copy from the UX spec
 * copy table (§7).
 */

export type UploadErrorReason =
  | "too_large"
  | "wrong_type"
  | "heic"
  | "upload_failed"
  | "refused"
  | "not_enabled"
  | "session_ended";

export type UploadState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "preparing" }
  | { status: "uploading"; progress: number }
  | { status: "done"; url: string }
  | { status: "error"; reason: UploadErrorReason }
  | { status: "cancelled" };

export type UploadEvent =
  | { type: "choose" }
  | { type: "check_failed"; reason: "too_large" | "wrong_type" | "heic" }
  | { type: "check_passed" }
  | { type: "prepare_failed"; reason: "heic" | "refused" }
  | { type: "prepared" }
  | { type: "progress"; loaded: number; total: number }
  | { type: "response"; status: number; body: unknown }
  | { type: "network_error" }
  | { type: "signed_out" }
  | { type: "cancel" }
  | { type: "reset" };

export const IDLE: UploadState = { status: "idle" };

/** "Preparing photo…" appears only if preparing takes longer than this (UX §2.2.2). */
export const PREPARING_DELAY_MS = 150;

/** A request is in flight or about to be: the form's Save waits for it. */
export function isBusy(state: UploadState): boolean {
  return state.status === "checking" || state.status === "preparing" || state.status === "uploading";
}

export function uploadReducer(state: UploadState, event: UploadEvent): UploadState {
  switch (event.type) {
    case "choose":
      return { status: "checking" };
    case "check_failed":
      return state.status === "checking" ? { status: "error", reason: event.reason } : state;
    case "check_passed":
      return state.status === "checking" ? { status: "preparing" } : state;
    case "prepare_failed":
      return state.status === "preparing" ? { status: "error", reason: event.reason } : state;
    case "prepared":
      return state.status === "preparing" ? { status: "uploading", progress: 0 } : state;
    case "progress": {
      if (state.status !== "uploading" || !(event.total > 0)) return state;
      const progress = Math.min(100, Math.max(state.progress, Math.floor((event.loaded / event.total) * 100)));
      return { status: "uploading", progress };
    }
    case "response":
      return state.status === "uploading" ? responseOutcome(event.status, event.body) : state;
    case "network_error":
      return state.status === "uploading" ? { status: "error", reason: "upload_failed" } : state;
    case "signed_out":
      return isBusy(state) ? { status: "error", reason: "session_ended" } : state;
    case "cancel":
      return isBusy(state) ? { status: "cancelled" } : state;
    case "reset":
      return IDLE;
  }
}

/** The codes `POST /api/admin/images` and `loadCaller` return, and what each means here. */
const CODE_REASON: Record<string, UploadErrorReason> = {
  upload_not_enabled: "not_enabled",
  bad_image_type: "refused",
  image_too_large: "refused",
  missing_file: "refused",
  invalid_form: "refused",
  forbidden: "session_ended",
  ACCOUNT_SUSPENDED: "session_ended",
  NO_PROFILE: "session_ended",
  FORBIDDEN: "session_ended",
};

/**
 * The state after the server answered. Codes are read from `error` first, then
 * `code` (D2: this route sends `{ error: <code> }`, `loadCaller` sends
 * `{ error: <message>, code }`); without a known code, the HTTP status decides.
 */
export function responseOutcome(status: number, body: unknown): UploadState {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  if (status === 201 && typeof record.url === "string" && record.url.length > 0) {
    return { status: "done", url: record.url };
  }
  for (const candidate of [record.error, record.code]) {
    if (typeof candidate === "string" && candidate in CODE_REASON) {
      return { status: "error", reason: CODE_REASON[candidate] };
    }
  }
  if (status === 401 || status === 403) return { status: "error", reason: "session_ended" };
  if (status === 400 || status === 413) return { status: "error", reason: "refused" };
  return { status: "error", reason: "upload_failed" };
}

/** The UX spec's exact copy for each failure (§2.2.3, §7). */
export const UPLOAD_ERROR_MESSAGE: Record<UploadErrorReason, string> = {
  too_large: "This photo is over 20 MB. Choose a smaller one.",
  wrong_type: "Use a JPG, PNG or WebP photo.",
  heic: "This photo's format can't be opened here. Use a JPG or PNG photo.",
  upload_failed: "Upload failed. Check your connection and try again.",
  refused: "This file isn't a usable photo. Try a different one.",
  not_enabled: "Photo upload isn't available yet. Paste an image URL instead.",
  session_ended: "Your session has ended. Sign in again to upload photos.",
};

/** Only a failed upload offers "Try again" with the same photo. */
export function canRetry(reason: UploadErrorReason): boolean {
  return reason === "upload_failed";
}

/** A 503 `upload_not_enabled` switches the field to the paste-URL view. */
export function switchesToUrlView(reason: UploadErrorReason): boolean {
  return reason === "not_enabled";
}

/**
 * The polite live-region text while uploading: quarter steps only (25, 50, 75),
 * so a screen reader is not read every percent (UX §6). Empty otherwise.
 */
export function progressAnnouncement(state: UploadState): string {
  if (state.status !== "uploading") return "";
  const quarter = Math.floor(state.progress / 25) * 25;
  return quarter >= 25 && quarter <= 75 ? `Uploading photo, ${quarter}%` : "";
}

/**
 * Whether a URL looks like one of our uploads (a Firebase download URL for
 * `products/` or `intros/`). Only used to choose a helper line; the server
 * decides what may be deleted.
 */
export function isUploadedImageUrl(url: string): boolean {
  return /\/v0\/b\/[^/]+\/o\/(products|intros)%2F/.test(url);
}

/**
 * After a **successful** save only: the replaced image to send to
 * `DELETE /api/admin/images`, or null. Null when uploads are off, when the
 * original was empty, or when nothing changed. The server makes the final
 * decision (ours, under `products/`, and no product still using it).
 */
export function cleanupAfterSave({
  uploadsEnabled,
  originalUrl,
  savedUrl,
}: {
  uploadsEnabled: boolean;
  originalUrl: string;
  savedUrl: string;
}): string | null {
  if (!uploadsEnabled) return null;
  const original = originalUrl.trim();
  if (original.length === 0) return null;
  if (original === savedUrl.trim()) return null;
  return original;
}
