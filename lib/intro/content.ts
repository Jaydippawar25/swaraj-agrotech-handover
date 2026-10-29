/**
 * M6.2 CR-3 — the intro's content rules, shared by the editor and the API
 * (plan §2A, Rev 6: a video intro — one screen, no slides). Pure: no React, no
 * Firebase, so `tests/m62.intro-content.test.ts` pins them directly.
 *
 * `settings/intro` is `{ enabled, title (1–80), body (0–600), video: { url,
 * posterUrl? } | null, buttonLabel (1–24), updatedAt }` — no editor uid: every
 * signed-in user can read `settings/*` (plan Rev 4). A document in the old
 * slide shape has no title, so it fails validation and is never shown.
 */

export interface IntroVideo {
  url: string;
  /** Omitted when there is no cover image. */
  posterUrl?: string;
}

export interface IntroContent {
  enabled: boolean;
  title: string;
  body: string;
  video: IntroVideo | null;
  buttonLabel: string;
}

/** What a member's dialog needs (the stored content without `enabled`). */
export type IntroDisplay = Omit<IntroContent, "enabled">;

export const INTRO_LIMITS = {
  title: 80,
  body: 600,
  buttonLabel: 24,
  url: 2048,
} as const;

/** The editor's starting point when nothing valid is stored (plan §2A). */
export const DEFAULT_INTRO_CONTENT: IntroContent = {
  enabled: false,
  title: "",
  body: "",
  video: null,
  buttonLabel: "Get started",
};

/** Characters as the editor counts them: code points, so an emoji is one. */
export function charCount(text: string): number {
  return [...text].length;
}

export const tooLong = (limit: number) => `Shorten this to ${limit} characters.`;

/** Messages: the copy tables' (UX §7, plan §2A), plus a few API-facing ones (D27, D36). */
export const INTRO_MESSAGES = {
  titleEmpty: "Add a title.",
  buttonLabelEmpty: "Add a button label.",
  videoPage: "This link is a web page, not a video file. Paste a link that ends in .mp4 or .webm.",
  videoUrl: "Use a video link that starts with https://.",
  imageUrl: "Use an image link that starts with https://.",
  enabled: "enabled must be true or false.",
  video: "video must be an object with a url, or null.",
} as const;

function httpsUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

/** An empty string, or an `https:` URL of at most 2048 characters. */
export function isAllowedImageUrl(url: string): boolean {
  if (url === "") return true;
  return url.length <= INTRO_LIMITS.url && httpsUrl(url) !== null;
}

/** Hosts whose links are web pages that play a video, not video files (plan §2A). */
const PAGE_HOSTS = ["youtube.com", "youtube-nocookie.com", "youtu.be", "vimeo.com"];

/** True for a YouTube or Vimeo page link (any subdomain), which a video element can't play. */
export function isVideoPageLink(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  return PAGE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/**
 * Why a video link can't be used, or null when it can: not a page host,
 * `https:`, at most 2048 characters.
 */
export function videoUrlError(url: string): string | null {
  if (url.length > INTRO_LIMITS.url) return tooLong(INTRO_LIMITS.url);
  if (isVideoPageLink(url)) return INTRO_MESSAGES.videoPage;
  if (!httpsUrl(url)) return INTRO_MESSAGES.videoUrl;
  return null;
}

export type IntroFieldErrors = Record<string, string>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function checkText(value: string, limit: number, emptyMessage: string | null): string | null {
  if (value.length === 0) return emptyMessage;
  if (charCount(value) > limit) return tooLong(limit);
  return null;
}

/**
 * Validates and cleans intro content: every text trimmed; an empty cover image
 * dropped. Errors are keyed `enabled`, `title`, `body`, `buttonLabel`, `video`,
 * `video.url` and `video.posterUrl`.
 */
export function validateIntroContent(input: unknown):
  | { ok: true; value: IntroContent }
  | { ok: false; fieldErrors: IntroFieldErrors } {
  const record = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const errors: IntroFieldErrors = {};

  if (typeof record.enabled !== "boolean") errors.enabled = INTRO_MESSAGES.enabled;

  const title = text(record.title);
  const titleError = checkText(title, INTRO_LIMITS.title, INTRO_MESSAGES.titleEmpty);
  if (titleError) errors.title = titleError;

  const body = text(record.body);
  const bodyError = checkText(body, INTRO_LIMITS.body, null);
  if (bodyError) errors.body = bodyError;

  const buttonLabel = text(record.buttonLabel);
  const buttonError = checkText(buttonLabel, INTRO_LIMITS.buttonLabel, INTRO_MESSAGES.buttonLabelEmpty);
  if (buttonError) errors.buttonLabel = buttonError;

  let video: IntroVideo | null = null;
  if (record.video !== null && record.video !== undefined) {
    if (typeof record.video !== "object" || Array.isArray(record.video)) {
      errors.video = INTRO_MESSAGES.video;
    } else {
      const raw = record.video as Record<string, unknown>;
      const url = text(raw.url);
      const posterUrl = text(raw.posterUrl);
      const urlError = url.length === 0 ? INTRO_MESSAGES.videoUrl : videoUrlError(url);
      if (urlError) errors["video.url"] = urlError;
      if (!isAllowedImageUrl(posterUrl)) {
        errors["video.posterUrl"] = posterUrl.length > INTRO_LIMITS.url ? tooLong(INTRO_LIMITS.url) : INTRO_MESSAGES.imageUrl;
      }
      video = posterUrl ? { url, posterUrl } : { url };
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, value: { enabled: record.enabled as boolean, title, body, video, buttonLabel } };
}

/**
 * Whether now is a "free moment" to open the intro (UX §2.5.1): never during
 * checkout, and never over another open dialog.
 */
export function canOpenIntro({ pathname, dialogOpen }: { pathname: string; dialogOpen: boolean }): boolean {
  if (dialogOpen) return false;
  return !(pathname === "/checkout" || pathname.startsWith("/checkout/"));
}

/**
 * Whether the intro video may start by itself (plan §2A): muted autoplay,
 * except when the member asks for reduced motion or the browser reports Data
 * Saver — then the cover and a "Play video" button show instead.
 */
export function shouldAutoplay({ reducedMotion, saveData }: { reducedMotion: boolean; saveData: boolean }): boolean {
  return !reducedMotion && !saveData;
}
