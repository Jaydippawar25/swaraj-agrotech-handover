import { describe, expect, it } from "vitest";
import {
  extractYouTubeId,
  validateBlogPayload,
  youtubeEmbedUrl,
  youtubeThumbnailUrl,
} from "@/lib/content/blogs-videos";

describe("YouTube URL extraction and blog/video validation", () => {
  it("extracts valid 11-char IDs from standard, short, shorts, live, and embed URLs", () => {
    expect(extractYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=15s")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeId("https://youtu.be/dQw4w9WgXcQ?si=abc")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeId("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeId("https://www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeId("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(extractYouTubeId("not a url")).toBeNull();
  });

  it("derives embed and thumbnail URLs cleanly", () => {
    expect(youtubeEmbedUrl("dQw4w9WgXcQ")).toBe("https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0");
    expect(youtubeThumbnailUrl("dQw4w9WgXcQ")).toBe("https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
  });

  it("validates YouTube video posts and auto-populates thumbnail", () => {
    const res = validateBlogPayload({
      type: "video",
      title: "Organic Crop Booster Demo",
      category: "Product Demo",
      youtubeUrl: "https://youtu.be/dQw4w9WgXcQ",
      published: true,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.youtubeId).toBe("dQw4w9WgXcQ");
      expect(res.value.thumbnailUrl).toBe("https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
      expect(res.value.published).toBe(true);
    }
  });

  it("rejects video posts without a valid YouTube URL and short blog content", () => {
    expect(
      validateBlogPayload({
        type: "video",
        title: "Demo Video",
        youtubeUrl: "https://vimeo.com/12345",
      }).ok
    ).toBe(false);

    expect(
      validateBlogPayload({
        type: "blog",
        title: "Soil Health Guide",
        content: "Short",
      }).ok
    ).toBe(false);
  });
});
