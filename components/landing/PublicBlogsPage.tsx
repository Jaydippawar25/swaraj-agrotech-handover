"use client";

import React, { useEffect, useMemo, useState } from "react";
import type { BlogPostItem } from "@/lib/content/blogs-videos";
import { BlogVideoCards } from "./BlogVideoCards";

type FilterType = "all" | "blog" | "video";

export function PublicBlogsPage() {
  const [posts, setPosts] = useState<BlogPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<FilterType>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/blogs", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { posts?: BlogPostItem[] };
        if (!cancelled && Array.isArray(body.posts)) {
          setPosts(body.posts);
        }
      } catch {
        // Keep empty list cleanly
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    posts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ["all", ...Array.from(set)];
  }, [posts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return posts.filter((p) => {
      if (typeFilter !== "all" && p.type !== typeFilter) return false;
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
      if (q) {
        return (
          p.title.toLowerCase().includes(q) ||
          p.summary.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [posts, typeFilter, categoryFilter, search]);

  const blogCount = posts.filter((p) => p.type === "blog").length;
  const videoCount = posts.filter((p) => p.type === "video").length;

  return (
    <div className="bg-gradient-to-b from-emerald-50/70 via-white to-emerald-50/30 min-h-[75vh] py-14 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center max-w-3xl mx-auto mb-10">
          <span className="inline-flex items-center gap-2 rounded-full bg-white border border-emerald-200 px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 shadow-2xs">
            Swaraj Agro Knowledge Hub
          </span>
          <h1 className="mt-4 text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900">
            Agro Blogs &amp; <span className="text-[#12682c]">YouTube Videos</span>
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Field demonstrations, crop nutrition guides, pest management tips, and farmer success
            stories published directly by Swaraj Agrotech.
          </p>
        </div>

        {/* Filter & Search Bar */}
        <div className="rounded-2xl bg-white border border-emerald-100 p-4 shadow-sm mb-8 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "all", label: `All (${posts.length})` },
                { key: "blog", label: `Agro Blogs (${blogCount})` },
                { key: "video", label: `YouTube Videos (${videoCount})` },
              ] as Array<{ key: FilterType; label: string }>
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTypeFilter(tab.key)}
                className={`px-4 py-2 rounded-full text-xs font-bold cursor-pointer transition-colors border ${
                  typeFilter === tab.key
                    ? "bg-[#12682c] text-white border-[#12682c]"
                    : "bg-emerald-50/60 text-slate-700 border-emerald-100 hover:bg-emerald-100/70"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            {categories.length > 1 && (
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-10 px-3 rounded-xl border border-emerald-200 bg-white text-sm font-medium text-slate-800 outline-none focus:border-emerald-600"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === "all" ? "All Categories" : cat}
                  </option>
                ))}
              </select>
            )}
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search blogs or videos..."
              aria-label="Search blogs or videos"
              className="h-10 px-3.5 rounded-xl border border-emerald-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-emerald-600 min-w-56"
            />
          </div>
        </div>

        {/* Content Grid */}
        {loading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 rounded-3xl bg-emerald-50/60 border border-emerald-100 animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl bg-white border border-emerald-100 p-12 text-center shadow-sm">
            <h2 className="text-xl font-bold text-slate-900 m-0">
              {posts.length === 0 ? "No blogs or videos published yet" : "No matching blogs or videos"}
            </h2>
            <p className="text-sm text-slate-600 mt-2 mb-0">
              {posts.length === 0
                ? "Swaraj Agro farming guides and YouTube videos uploaded from the Super Admin dashboard will appear here."
                : "Try clearing your search or selecting a different category."}
            </p>
          </div>
        ) : (
          <BlogVideoCards posts={filtered} columns={3} />
        )}
      </div>
    </div>
  );
}
