"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Textarea } from "@/components/ui/Textarea";
import { Toast } from "@/components/ui/Toast";
import { ImageField } from "@/components/uploads/ImageField";
import { imageUploadEnabled } from "@/lib/uploads/flags";
import {
  extractYouTubeId,
  SUGGESTED_BLOG_CATEGORIES,
  youtubeThumbnailUrl,
  type BlogPostItem,
  type BlogPostType,
} from "@/lib/content/blogs-videos";

type FilterTab = "all" | "blog" | "video";

export default function AdminBlogsPage() {
  const { user } = useAuth();
  const [posts, setPosts] = useState<BlogPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<FilterTab>("all");
  const [toast, setToast] = useState<string | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BlogPostItem | null>(null);
  const [type, setType] = useState<BlogPostType>("blog");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Farming Guide");
  const [summary, setSummary] = useState("");
  const [content, setContent] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [blogUrl, setBlogUrl] = useState("");
  const [thumbnailUrl, setThumbnailUrl] = useState("");
  const [bottomImageUrl, setBottomImageUrl] = useState("");
  const [published, setPublished] = useState(true);
  const [imageBusy, setImageBusy] = useState(false);
  const [bottomImageBusy, setBottomImageBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<BlogPostItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadPosts = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/blogs", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const body = (await res.json().catch(() => ({}))) as { posts?: BlogPostItem[]; error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't load blogs and videos.");
      setPosts(body.posts ?? []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Couldn't load blogs and videos.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await loadPosts();
    })();
    return () => {
      cancelled = true;
    };
  }, [user, loadPosts]);

  const openCreate = (initialType: BlogPostType = "blog") => {
    setEditing(null);
    setType(initialType);
    setTitle("");
    setCategory(initialType === "video" ? "Product Demo" : "Farming Guide");
    setSummary("");
    setContent("");
    setYoutubeUrl("");
    setBlogUrl("");
    setThumbnailUrl("");
    setBottomImageUrl("");
    setPublished(true);
    setImageBusy(false);
    setBottomImageBusy(false);
    setFormError("");
    setModalOpen(true);
  };

  const openEdit = (post: BlogPostItem) => {
    setEditing(post);
    setType(post.type);
    setTitle(post.title);
    setCategory(post.category);
    setSummary(post.summary);
    setContent(post.content);
    setYoutubeUrl(post.youtubeUrl);
    setBlogUrl(post.blogUrl ?? "");
    setThumbnailUrl(post.thumbnailUrl);
    setBottomImageUrl(post.bottomImageUrl ?? "");
    setPublished(post.published);
    setImageBusy(false);
    setBottomImageBusy(false);
    setFormError("");
    setModalOpen(true);
  };

  const parsedYouTubeId = useMemo(() => extractYouTubeId(youtubeUrl), [youtubeUrl]);
  const previewThumb =
    type === "video"
      ? thumbnailUrl.trim() || (parsedYouTubeId ? youtubeThumbnailUrl(parsedYouTubeId) : "")
      : thumbnailUrl.trim();
  const previewBottomImage = bottomImageUrl.trim();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving || imageBusy || bottomImageBusy) return;

    setSaving(true);
    setFormError("");
    try {
      const token = await user.getIdToken();
      const url = editing ? `/api/admin/blogs/${encodeURIComponent(editing.id)}` : "/api/admin/blogs";
      const method = editing ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          type,
          title,
          category,
          summary,
          content,
          youtubeUrl: type === "video" ? youtubeUrl : "",
          blogUrl: type === "blog" ? blogUrl : "",
          thumbnailUrl,
          bottomImageUrl: type === "blog" ? bottomImageUrl : "",
          published,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't save post.");

      setModalOpen(false);
      setToast(editing ? "Post updated." : type === "video" ? "YouTube video uploaded." : "Blog article uploaded.");
      await loadPosts();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Couldn't save post.");
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublished = async (post: BlogPostItem) => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/blogs/${encodeURIComponent(post.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ published: !post.published }),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't update status.");
      setToast(post.published ? "Moved to drafts." : "Published to landing page.");
      await loadPosts();
    } catch (err: unknown) {
      setToast(err instanceof Error ? err.message : "Couldn't update status.");
    }
  };

  const handleDelete = async () => {
    if (!user || !deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/blogs/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't delete post.");
      setDeleteTarget(null);
      setToast("Post deleted.");
      await loadPosts();
    } catch (err: unknown) {
      setToast(err instanceof Error ? err.message : "Couldn't delete post.");
    } finally {
      setDeleting(false);
    }
  };

  const blogCount = posts.filter((p) => p.type === "blog").length;
  const videoCount = posts.filter((p) => p.type === "video").length;
  const publishedCount = posts.filter((p) => p.published).length;

  const visiblePosts = useMemo(() => {
    if (tab === "all") return posts;
    return posts.filter((p) => p.type === tab);
  }, [posts, tab]);

  return (
    <div className="flex flex-col gap-5 pb-12 animate-[sw-fade-in_220ms_ease-out]">
      <AdminHeroBanner
        bgImage="/images/heroes/hero-blogs.jpg"
        bgPosition="object-[25%_55%]"
        bgFrameClass="w-[64%] sm:w-[54%] lg:w-[48%]"
        eyebrow="Content & Media"
        title="Agro Blogs &"
        accentWord="Videos"
        description="Upload farming articles and YouTube videos. Published items appear automatically on the landing page and /blogs page."
        actions={
          <>
            <button
              type="button"
              onClick={() => openCreate("video")}
              className="inline-flex items-center justify-center h-10 px-4 rounded-full bg-surface/95 border border-emerald-200 dark:border-border text-[#146c2e] dark:text-emerald-400 text-xs font-bold shadow-xs hover:bg-primary-soft transition-colors cursor-pointer"
            >
              + Add YouTube Video
            </button>
            <button
              type="button"
              onClick={() => openCreate("blog")}
              className="inline-flex items-center justify-center h-10 px-5 rounded-full bg-[#12682c] text-white text-xs font-bold shadow-lg shadow-emerald-950/20 hover:bg-[#0d5022] transition-all cursor-pointer"
            >
              + Add Agro Blog
            </button>
          </>
        }
      />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {/* Summary Stats — Clean Horizontal Cards matching Products */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <div className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
            </svg>
          </div>
          <div>
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{posts.length}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">Total Posts</div>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <div className="w-11 h-11 rounded-full bg-primary-soft text-primary flex items-center justify-center shrink-0">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
            </svg>
          </div>
          <div>
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{blogCount}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">Agro Blogs</div>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <div className="w-11 h-11 rounded-full bg-gold-soft text-gold flex items-center justify-center shrink-0">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
          </div>
          <div>
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{videoCount}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">YouTube Videos</div>
          </div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_4px_18px_-10px_rgba(18,104,44,0.12)]">
          <div className="w-11 h-11 rounded-full bg-surface-muted text-text-secondary flex items-center justify-center shrink-0">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
          </div>
          <div>
            <div className="text-2xl font-extrabold font-display text-text tabular-nums leading-tight">{publishedCount}</div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">Live on Website</div>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        {(
          [
            { key: "all", label: `All (${posts.length})` },
            { key: "blog", label: `Agro Blogs (${blogCount})` },
            { key: "video", label: `YouTube Videos (${videoCount})` },
          ] as Array<{ key: FilterTab; label: string }>
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`px-4 h-9 rounded-full text-xs font-semibold cursor-pointer transition-all border ${
              tab === item.key
                ? "sw-brand-pill-active"
                : "bg-surface text-text-secondary border-border hover:bg-surface-muted hover:text-text shadow-2xs"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && (
        <div className="flex flex-col gap-3" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      )}

      {!loading && error && (
        <ErrorState title="Couldn't load blogs and videos" message={error} onRetry={loadPosts} />
      )}

      {!loading && !error && visiblePosts.length === 0 && (
        <EmptyState
          title="No blogs or videos uploaded yet"
          description="Add your first farming blog or YouTube video so farmers and visitors can watch and read it on the landing page."
          action={
            <Button variant="primary" onClick={() => openCreate("blog")}>
              Add first blog or video
            </Button>
          }
        />
      )}

      {!loading && !error && visiblePosts.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visiblePosts.map((post) => (
            <Card key={post.id} className="overflow-hidden flex flex-col">
              <div className="relative h-44 bg-surface-muted overflow-hidden">
                {post.thumbnailUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={post.thumbnailUrl}
                    alt={post.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-primary/40 text-xs font-semibold">
                    Swaraj Agro Article
                  </div>
                )}
                <div className="absolute top-3 left-3 flex items-center gap-1.5">
                  <Badge variant={post.type === "video" ? "danger" : "success"}>
                    {post.type === "video" ? "YouTube Video" : "Agro Blog"}
                  </Badge>
                  <Badge variant={post.published ? "platinum" : "warning"}>
                    {post.published ? "Published" : "Draft"}
                  </Badge>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
                    {post.category}
                  </span>
                  <h3 className="m-0 mt-1 text-base font-bold text-text line-clamp-2">{post.title}</h3>
                  <p className="m-0 mt-1.5 text-xs text-text-secondary line-clamp-2">{post.summary}</p>
                </div>

                <div className="pt-3 border-t border-border flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void handleTogglePublished(post)}
                    className="text-xs font-semibold text-text-secondary hover:text-primary cursor-pointer bg-transparent border-none p-0"
                  >
                    {post.published ? "Unpublish" : "Publish"}
                  </button>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => openEdit(post)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => setDeleteTarget(post)}>
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Upload / Edit Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => { if (!saving) setModalOpen(false); }}
        dismissible={!saving}
        size="2xl"
        title={editing ? "Edit Blog / YouTube Video" : "Upload Blog or YouTube Video"}
      >
        <form onSubmit={handleSave} className="flex flex-col gap-4 mt-2">
          {/* Type Switch */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-surface-muted rounded-lg border border-border">
            <button
              type="button"
              onClick={() => setType("blog")}
              className={`py-2 rounded-md text-xs font-bold cursor-pointer border-none transition-colors ${
                type === "blog" ? "bg-surface text-primary shadow-xs" : "bg-transparent text-text-secondary"
              }`}
            >
              Agro Blog Article
            </button>
            <button
              type="button"
              onClick={() => setType("video")}
              className={`py-2 rounded-md text-xs font-bold cursor-pointer border-none transition-colors ${
                type === "video" ? "bg-surface text-danger shadow-xs" : "bg-transparent text-text-secondary"
              }`}
            >
              YouTube Video
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-8">
              <Input
                label="Title"
                placeholder={type === "video" ? "e.g. Organic Nutrient Schedule for Sugarcane" : "e.g. Improving Soil Carbon Naturally"}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                disabled={saving}
              />
            </div>
            <div className="sm:col-span-4">
              <Input
                label="Category"
                list="sw-blog-categories"
                placeholder="e.g. Crop Nutrition"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                disabled={saving}
              />
              <datalist id="sw-blog-categories">
                {SUGGESTED_BLOG_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          {type === "video" ? (
            <>
              <Input
                label="YouTube Video URL (required)"
                placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                required
                disabled={saving}
                helperText={
                  youtubeUrl.trim()
                    ? parsedYouTubeId
                      ? `YouTube Video ID detected: ${parsedYouTubeId}`
                      : "Enter a valid YouTube link (youtube.com/watch?v=..., youtu.be/..., or /shorts/...)"
                    : "Paste any YouTube video or Shorts link."
                }
                error={Boolean(youtubeUrl.trim()) && !parsedYouTubeId}
              />

              {previewThumb && (
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-surface-muted border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previewThumb} alt="Thumbnail preview" className="w-28 h-16 object-cover rounded-lg shrink-0" />
                  <span className="text-xs text-text-secondary">
                    Preview thumbnail ready for landing page and /blogs page.
                  </span>
                </div>
              )}

              {imageUploadEnabled() ? (
                <ImageField
                  kind="intro"
                  label="Cover photo (optional — auto-uses YouTube thumbnail if left blank)"
                  value={thumbnailUrl}
                  onChange={setThumbnailUrl}
                  disabled={saving}
                  onBusyChange={setImageBusy}
                />
              ) : (
                <Input
                  label="Cover image URL (optional — auto-uses YouTube thumbnail for videos)"
                  placeholder="https://... or /images/..."
                  value={thumbnailUrl}
                  onChange={(e) => setThumbnailUrl(e.target.value)}
                  disabled={saving}
                />
              )}
            </>
          ) : (
            <>
              {/* Upper-side Blog Photo */}
              {imageUploadEnabled() ? (
                <ImageField
                  kind="intro"
                  label="Top blog photo (optional)"
                  value={thumbnailUrl}
                  onChange={setThumbnailUrl}
                  disabled={saving}
                  onBusyChange={setImageBusy}
                />
              ) : (
                <Input
                  label="Top blog photo URL (optional)"
                  placeholder="https://... or /images/..."
                  value={thumbnailUrl}
                  onChange={(e) => setThumbnailUrl(e.target.value)}
                  disabled={saving}
                  helperText="Shown at the top of the blog article and on blog cards."
                />
              )}

              {previewThumb && (
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-surface-muted border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previewThumb} alt="Top blog photo preview" className="w-28 h-16 object-cover rounded-lg shrink-0" />
                  <span className="text-xs text-text-secondary">
                    Top photo ready for blog card and article header.
                  </span>
                </div>
              )}

              {/* Blog Reference Link */}
              <Input
                label="Blog link (optional)"
                placeholder="https://example.com/your-blog-article"
                value={blogUrl}
                onChange={(e) => setBlogUrl(e.target.value)}
                disabled={saving}
                helperText="Optional external/reference article link shown on the blog page."
                error={Boolean(blogUrl.trim()) && !/^https?:\/\//i.test(blogUrl.trim())}
              />
            </>
          )}

          <Input
            label="Short summary"
            placeholder="1–2 sentence preview shown on cards..."
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            disabled={saving}
          />

          <Textarea
            label={type === "blog" ? "Full blog article content" : "Video notes / description (optional)"}
            placeholder="Write farming insights, dosage guidance, or crop tips..."
            rows={type === "blog" ? 6 : 3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required={type === "blog"}
            disabled={saving}
          />

          {/* Bottom-of-blog Photo (Blog Articles only) */}
          {type === "blog" && (
            <>
              {imageUploadEnabled() ? (
                <ImageField
                  kind="intro"
                  label="Bottom blog photo (optional)"
                  value={bottomImageUrl}
                  onChange={setBottomImageUrl}
                  disabled={saving}
                  onBusyChange={setBottomImageBusy}
                />
              ) : (
                <Input
                  label="Bottom blog photo URL (optional)"
                  placeholder="https://... or /images/..."
                  value={bottomImageUrl}
                  onChange={(e) => setBottomImageUrl(e.target.value)}
                  disabled={saving}
                  helperText="Displayed at the bottom of the blog article."
                />
              )}

              {previewBottomImage && (
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-surface-muted border border-border">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={previewBottomImage} alt="Bottom blog photo preview" className="w-28 h-16 object-cover rounded-lg shrink-0" />
                  <span className="text-xs text-text-secondary">
                    Bottom photo ready to display at the end of the article.
                  </span>
                </div>
              )}
            </>
          )}

          <label className="flex items-center gap-2 text-label font-medium text-text cursor-pointer select-none">
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => setPublished(e.target.checked)}
              disabled={saving}
              className="w-4 h-4 accent-primary"
            />
            <span>Publish immediately on public landing page &amp; /blogs</span>
          </label>

          {formError && (
            <div role="alert" className="p-3 rounded-md bg-danger/10 border border-danger/20 text-danger text-xs">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2 border-t border-border">
            <Button type="button" variant="ghost" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={saving} disabled={saving || imageBusy || bottomImageBusy}>
              {saving ? "Saving..." : editing ? "Save changes" : "Upload & Save"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Confirm Delete Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        dismissible={!deleting}
        title="Delete post"
      >
        <div className="flex flex-col gap-4 mt-2">
          <p className="m-0 text-body text-text-secondary">
            Delete &ldquo;{deleteTarget?.title}&rdquo;? It will be removed from the landing page and /blogs immediately.
          </p>
          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete} loading={deleting}>
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
