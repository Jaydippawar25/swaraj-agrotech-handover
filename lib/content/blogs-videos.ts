export type BlogPostType = "blog" | "video";

export interface BlogPostItem {
  id: string;
  type: BlogPostType;
  title: string;
  category: string;
  summary: string;
  content: string;
  youtubeUrl: string;
  youtubeId: string | null;
  blogUrl: string;
  thumbnailUrl: string;
  bottomImageUrl: string;
  published: boolean;
  createdByName: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export const BLOG_TITLE_MAX = 140;
export const BLOG_CATEGORY_MAX = 50;
export const BLOG_SUMMARY_MAX = 320;
export const BLOG_CONTENT_MAX = 15000;
export const BLOG_URL_MAX = 500;

export const SUGGESTED_BLOG_CATEGORIES = [
  "Crop Nutrition",
  "Soil Health",
  "Pest & Disease Control",
  "Farming Guide",
  "Product Demo",
  "Farmer Success",
] as const;

/**
 * Extracts an 11-character YouTube video ID from standard watch, short, live,
 * shorts, or embed URLs (or raw 11-char IDs). Returns null when unrecognized.
 */
export function extractYouTubeId(rawUrl: string): string | null {
  const input = rawUrl.trim();
  if (!input) return null;

  if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
    return input;
  }

  let parsed: URL;
  try {
    parsed = new URL(input.startsWith("http") ? input : `https://${input}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  if (host === "youtu.be") {
    const id = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }

  if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    const vParam = parsed.searchParams.get("v");
    if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
      return vParam;
    }
    const parts = parsed.pathname.split("/").filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live" || parts[0] === "v")
    ) {
      const id = parts[1];
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
  }

  return null;
}

export function youtubeEmbedUrl(youtubeId: string): string {
  return `https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?rel=0`;
}

export function youtubeThumbnailUrl(youtubeId: string): string {
  return `https://img.youtube.com/vi/${encodeURIComponent(youtubeId)}/hqdefault.jpg`;
}

export function youtubeWatchUrl(youtubeId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}`;
}

export interface ValidatedBlogPayload {
  type: BlogPostType;
  title: string;
  category: string;
  summary: string;
  content: string;
  youtubeUrl: string;
  youtubeId: string | null;
  blogUrl: string;
  thumbnailUrl: string;
  bottomImageUrl: string;
  published: boolean;
}

export function validateBlogPayload(
  raw: unknown
): { ok: true; value: ValidatedBlogPayload } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ok: false, error: "Invalid request payload." };
  }
  const obj = raw as Record<string, unknown>;

  const type = obj.type === "video" ? "video" : obj.type === "blog" ? "blog" : null;
  if (!type) {
    return { ok: false, error: "Post type must be blog or video." };
  }

  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  if (title.length < 3 || title.length > BLOG_TITLE_MAX) {
    return { ok: false, error: `Title must be 3 to ${BLOG_TITLE_MAX} characters.` };
  }

  const categoryRaw = typeof obj.category === "string" ? obj.category.trim() : "";
  const category = categoryRaw || (type === "video" ? "Product Demo" : "Farming Guide");
  if (category.length > BLOG_CATEGORY_MAX) {
    return { ok: false, error: `Category must be ${BLOG_CATEGORY_MAX} characters or fewer.` };
  }

  const summary = typeof obj.summary === "string" ? obj.summary.trim() : "";
  if (summary.length > BLOG_SUMMARY_MAX) {
    return { ok: false, error: `Summary must be ${BLOG_SUMMARY_MAX} characters or fewer.` };
  }

  const content = typeof obj.content === "string" ? obj.content.trim() : "";
  if (type === "blog" && content.length < 10) {
    return { ok: false, error: "Blog article content must be at least 10 characters." };
  }
  if (content.length > BLOG_CONTENT_MAX) {
    return { ok: false, error: `Article content must be ${BLOG_CONTENT_MAX} characters or fewer.` };
  }

  const youtubeUrl = type === "video" && typeof obj.youtubeUrl === "string" ? obj.youtubeUrl.trim() : "";
  if (youtubeUrl.length > BLOG_URL_MAX) {
    return { ok: false, error: "YouTube URL is too long." };
  }

  let youtubeId: string | null = null;
  if (type === "video") {
    if (!youtubeUrl) {
      return { ok: false, error: "A YouTube video URL is required for video posts." };
    }
    youtubeId = extractYouTubeId(youtubeUrl);
    if (!youtubeId) {
      return { ok: false, error: "Enter a valid YouTube video URL (youtube.com or youtu.be)." };
    }
  }

  const blogUrl = type === "blog" && typeof obj.blogUrl === "string" ? obj.blogUrl.trim() : "";
  if (blogUrl.length > 2048) {
    return { ok: false, error: "Blog link URL is too long." };
  }
  if (blogUrl && !/^https?:\/\//i.test(blogUrl)) {
    return { ok: false, error: "Blog link must start with https:// or http://." };
  }

  const customThumb = typeof obj.thumbnailUrl === "string" ? obj.thumbnailUrl.trim() : "";
  if (customThumb.length > 2048) {
    return { ok: false, error: "Cover image URL is too long." };
  }
  if (customThumb && !/^https?:\/\/|^\/[^/]/i.test(customThumb)) {
    return { ok: false, error: "Cover image URL must start with https:// or /." };
  }

  const bottomImageUrl = type === "blog" && typeof obj.bottomImageUrl === "string" ? obj.bottomImageUrl.trim() : "";
  if (bottomImageUrl.length > 2048) {
    return { ok: false, error: "Bottom image URL is too long." };
  }
  if (bottomImageUrl && !/^https?:\/\/|^\/[^/]/i.test(bottomImageUrl)) {
    return { ok: false, error: "Bottom image URL must start with https:// or /." };
  }

  const thumbnailUrl = customThumb || (youtubeId ? youtubeThumbnailUrl(youtubeId) : "");
  const published = typeof obj.published === "boolean" ? obj.published : true;

  return {
    ok: true,
    value: {
      type,
      title,
      category,
      summary: summary || (content ? content.slice(0, 180) : title),
      content,
      youtubeUrl: youtubeId ? youtubeWatchUrl(youtubeId) : "",
      youtubeId,
      blogUrl,
      thumbnailUrl,
      bottomImageUrl,
      published,
    },
  };
}
