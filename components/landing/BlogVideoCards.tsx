"use client";

import React from "react";
import Link from "next/link";
import type { BlogPostItem } from "@/lib/content/blogs-videos";
import { ArrowRight } from "./icons";

function formatPostDate(ms: number): string {
  if (!ms) return "";
  try {
    return new Date(ms).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return "";
  }
}

export function BlogVideoCards({
  posts,
  columns = 3,
}: {
  posts: readonly BlogPostItem[];
  columns?: 2 | 3;
}) {
  const gridClass =
    columns === 2
      ? "grid gap-6 md:grid-cols-2"
      : "grid gap-6 sm:grid-cols-2 lg:grid-cols-3";

  return (
    <div className={gridClass}>
      {posts.map((post) => {
        const isVideo = post.type === "video" || Boolean(post.youtubeId);
        const dateLabel = formatPostDate(post.createdAtMs);
        return (
          <Link
            key={post.id}
            href={`/blogs/${encodeURIComponent(post.id)}`}
            className="group rounded-3xl border border-emerald-100 bg-white overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col no-underline"
          >
            <div className="relative h-52 bg-emerald-50 overflow-hidden">
              {post.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={post.thumbnailUrl}
                  alt={post.title}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-emerald-100 via-lime-50 to-emerald-50 flex items-center justify-center px-6 text-center">
                  <span className="text-sm font-bold text-emerald-800/70">
                    Swaraj Agrotech Knowledge Hub
                  </span>
                </div>
              )}

              {isVideo && (
                <div className="absolute inset-0 bg-emerald-950/25 group-hover:bg-emerald-950/15 transition-colors flex items-center justify-center">
                  <span className="w-14 h-14 rounded-full bg-red-600 text-white shadow-xl flex items-center justify-center group-hover:scale-110 transition-transform">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                  </span>
                </div>
              )}

              <span
                className={`absolute top-3 left-3 rounded-full px-3 py-1 text-[11px] font-bold shadow-xs ${
                  post.type === "video"
                    ? "bg-red-600 text-white"
                    : "bg-white/95 text-emerald-800"
                }`}
              >
                {post.type === "video" ? "YouTube Video" : "Agro Blog"}
              </span>

              {post.category && (
                <span className="absolute top-3 right-3 rounded-full bg-emerald-950/75 text-white px-2.5 py-1 text-[11px] font-semibold backdrop-blur-xs">
                  {post.category}
                </span>
              )}
            </div>

            <div className="p-6 flex-1 flex flex-col justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 line-clamp-2 group-hover:text-emerald-700 transition-colors m-0">
                  {post.title}
                </h3>
                {post.summary && (
                  <p className="mt-2 mb-0 text-sm text-slate-600 line-clamp-3 leading-relaxed">
                    {post.summary}
                  </p>
                )}
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">
                  {dateLabel ? `${dateLabel} · ` : ""}
                  {post.createdByName || "Swaraj Agrotech"}
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-[#12682c] group-hover:translate-x-0.5 transition-transform">
                  {post.type === "video" ? "Watch Video" : "Read Article"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
