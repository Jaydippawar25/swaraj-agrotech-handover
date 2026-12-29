"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { youtubeEmbedUrl, type BlogPostItem } from "@/lib/content/blogs-videos";
import { BlogVideoCards } from "./BlogVideoCards";

function formatPostDate(ms: number): string {
  if (!ms) return "";
  try {
    return new Date(ms).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

function estimateReadMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

export function PublicBlogDetailPage({ postId }: { postId: string }) {
  const [post, setPost] = useState<BlogPostItem | null>(null);
  const [related, setRelated] = useState<BlogPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setNotFound(false);
      try {
        const res = await fetch(`/api/blogs/${encodeURIComponent(postId)}`, {
          cache: "no-store",
        });
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return;
        }
        if (!res.ok) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const body = (await res.json()) as {
          post?: BlogPostItem;
          related?: BlogPostItem[];
        };
        if (!cancelled) {
          if (!body.post) {
            setNotFound(true);
          } else {
            setPost(body.post);
            setRelated(Array.isArray(body.related) ? body.related : []);
          }
        }
      } catch {
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [postId]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (loading) {
    return (
      <div className="bg-gradient-to-b from-emerald-50/70 via-white to-emerald-50/30 min-h-[75vh] py-12 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="h-6 w-44 rounded-full bg-emerald-100/70 animate-pulse" />
          <div className="h-12 w-4/5 rounded-2xl bg-emerald-100/70 animate-pulse" />
          <div className="h-80 w-full rounded-3xl bg-emerald-100/60 animate-pulse" />
          <div className="space-y-3">
            <div className="h-4 w-full rounded bg-slate-200/70 animate-pulse" />
            <div className="h-4 w-11/12 rounded bg-slate-200/70 animate-pulse" />
            <div className="h-4 w-3/4 rounded bg-slate-200/70 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (notFound || !post) {
    return (
      <div className="bg-gradient-to-b from-emerald-50/70 via-white to-emerald-50/30 min-h-[70vh] py-20 flex items-center">
        <div className="mx-auto max-w-lg px-4 text-center">
          <div className="rounded-3xl bg-white border border-emerald-100 p-10 shadow-sm">
            <h1 className="text-2xl font-extrabold text-slate-900 m-0">
              Blog or Video Not Found
            </h1>
            <p className="mt-2.5 text-sm text-slate-600 mb-6">
              This article may have been unpublished or removed. Explore our latest farming guides and videos below.
            </p>
            <Link
              href="/blogs"
              className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-full bg-[#12682c] text-white text-sm font-bold hover:bg-[#0d5022] transition-colors no-underline"
            >
              ← Back to Blogs &amp; Videos
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isVideo = post.type === "video" || Boolean(post.youtubeId);
  const dateLabel = formatPostDate(post.createdAtMs);
  const readMins = estimateReadMinutes(`${post.summary} ${post.content}`);

  return (
    <div className="bg-gradient-to-b from-emerald-50/70 via-white to-emerald-50/30 min-h-[75vh] py-10 sm:py-14">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        {/* Top Back Link & Share */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
          <Link
            href="/blogs"
            className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-white border border-emerald-200 text-xs font-bold text-[#12682c] hover:bg-emerald-50 shadow-2xs transition-colors no-underline"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            Back to Blogs &amp; Videos
          </Link>

          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-full bg-white border border-emerald-200 text-xs font-bold text-slate-700 hover:bg-emerald-50 hover:text-[#12682c] shadow-2xs transition-colors cursor-pointer"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
              <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
            </svg>
            {copied ? "Link Copied!" : "Share Link"}
          </button>
        </div>

        {/* Full Article / Video Card */}
        <article className="rounded-3xl bg-white border border-emerald-100 shadow-lg shadow-emerald-950/5 overflow-hidden">
          {/* Header Meta */}
          <div className="px-6 pt-7 pb-5 sm:px-10 sm:pt-9 sm:pb-6 border-b border-emerald-100 bg-gradient-to-br from-[#f2fbf5] via-white to-[#eef8ff]">
            <div className="flex items-center gap-2.5 flex-wrap mb-3.5">
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold shadow-2xs ${
                  isVideo ? "bg-red-600 text-white" : "bg-[#12682c] text-white"
                }`}
              >
                {isVideo ? "YouTube Video" : "Agro Blog"}
              </span>
              {post.category && (
                <span className="rounded-full bg-emerald-100/80 text-emerald-900 border border-emerald-200 px-3 py-1 text-xs font-bold">
                  {post.category}
                </span>
              )}
              {!isVideo && (
                <span className="text-xs font-medium text-slate-500">
                  {readMins} min read
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-slate-900 leading-tight m-0">
              {post.title}
            </h1>

            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm font-medium text-slate-600">
              <span className="font-bold text-[#12682c]">
                {post.createdByName || "Swaraj Agrotech"}
              </span>
              {dateLabel && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{dateLabel}</span>
                </>
              )}
            </div>
          </div>

          {/* Media: Full-width YouTube player or Hero Cover Image */}
          {post.youtubeId ? (
            <div className="px-6 pt-6 sm:px-10 sm:pt-8">
              <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-slate-900 shadow-md">
                <iframe
                  src={youtubeEmbedUrl(post.youtubeId)}
                  title={post.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              </div>
            </div>
          ) : post.thumbnailUrl ? (
            <div className="px-6 pt-6 sm:px-10 sm:pt-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={post.thumbnailUrl}
                alt={post.title}
                className="w-full max-h-[440px] object-cover rounded-2xl border border-emerald-100 shadow-sm"
              />
            </div>
          ) : null}

          {/* Summary Callout & Full Body */}
          <div className="px-6 py-7 sm:px-10 sm:py-9 space-y-6">
            {post.summary && (
              <p className="text-base sm:text-lg font-medium text-emerald-950 bg-emerald-50/80 border-l-4 border-[#12682c] px-5 py-4 rounded-r-2xl leading-relaxed m-0">
                {post.summary}
              </p>
            )}

            {post.content && (
              <div className="text-slate-700 text-base sm:text-[17px] leading-[1.8] whitespace-pre-line">
                {post.content}
              </div>
            )}

            {post.bottomImageUrl && (
              <div className="pt-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={post.bottomImageUrl}
                  alt={`${post.title} — additional image`}
                  className="w-full max-h-[460px] object-cover rounded-2xl border border-emerald-100 shadow-sm"
                />
              </div>
            )}

            {post.blogUrl && /^https?:\/\//i.test(post.blogUrl) && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-800">
                    Blog Link
                  </div>
                  <div className="text-sm text-slate-600 truncate max-w-md mt-0.5">
                    {post.blogUrl}
                  </div>
                </div>
                <a
                  href={post.blogUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full bg-[#12682c] text-white text-xs font-bold hover:bg-[#0d5022] transition-colors no-underline shrink-0"
                >
                  Open Blog Link ↗
                </a>
              </div>
            )}

            <div className="pt-6 border-t border-emerald-100 flex flex-wrap items-center justify-between gap-4">
              <Link
                href="/blogs"
                className="inline-flex items-center gap-2 h-10 px-5 rounded-full bg-[#12682c] text-white text-xs font-bold hover:bg-[#0d5022] transition-colors no-underline"
              >
                ← View All Blogs &amp; Videos
              </Link>
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-full border border-emerald-200 bg-emerald-50/60 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer"
              >
                {copied ? "Link Copied!" : "Copy Article Link"}
              </button>
            </div>
          </div>
        </article>
      </div>

      {/* Related Posts Section */}
      {related.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 mt-14 sm:mt-16">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
            <div>
              <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                Keep Reading
              </span>
              <h2 className="mt-1 text-2xl font-extrabold text-slate-900 m-0">
                More from Swaraj Agro Knowledge Hub
              </h2>
            </div>
            <Link
              href="/blogs"
              className="text-sm font-bold text-[#12682c] hover:underline no-underline"
            >
              Browse all →
            </Link>
          </div>
          <BlogVideoCards posts={related} columns={3} />
        </section>
      )}
    </div>
  );
}
