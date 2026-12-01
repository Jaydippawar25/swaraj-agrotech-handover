"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Menu } from "@/components/ui/Menu";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { useDebounced, useUserSearch } from "@/components/lists/useUserSearch";
import { SEARCH_MIN_LENGTH, searchSummary } from "@/lib/lists/pagination";
import {
  displayName,
  manageLabel,
  memberName,
  rankLines,
  roleChoiceChanges,
  roleEditorStart,
  sponsorLabel,
  statusBadgeVariant,
  statusLabel,
  userActions,
  type RoleChoice,
  type UserActionId,
} from "@/lib/users/users-view";

/**
 * User management (M5.1b §7.7 — closes I-27).
 *
 * Every `prompt()` and `alert()` is gone: roles and sponsors are edited in
 * modals, results are toasts, and failures appear inline in the modal that
 * caused them.
 *
 * API error codes are mapped to plain language (see `messageForCode`), because
 * `SPONSOR_CHAIN_CORRUPT` means nothing to the person doing the work. The API
 * remains the authority — the UI only hides actions it knows would be refused.
 *
 * M6.1 B6 (I-42, plan R6 Rev 3): nothing here filters a loaded page.
 * - Browsing is paged on the server (document-id order, the admin scope applied
 *   while reading), with "Load more"; each row carries its `sponsorName`.
 * - Search asks the server (300 ms after typing stops, 2+ characters) and its
 *   results replace the list; clearing the box returns to page 1.
 * - The sponsor picker searches clients on the server and never offers the
 *   user themselves; the server's `assertSponsorAssignable` still decides.
 * - The downline warning comes from the server's count when the roles dialog
 *   opens, and never shows 0 on a failure.
 * - After any action the current view reloads (page 1, or the same search).
 *
 * v0.5.2 (owner decision 2a): six columns — Member (name over email), Roles,
 * Rank (rank over team count), Sponsor, Status — and one Manage menu per row
 * holding the actions the row allows. Cell text and the action list come from
 * `lib/users/users-view.ts`; the dialogs and API calls are unchanged.
 *
 * M6.4 E1 (decision 1, UX §2.1): an account holds one of three role sets. The
 * Roles cell shows one badge for the set, and Change role is a radio group of
 * Client, Admin + client and a disabled Superadmin (set in the Firebase console
 * only). Both sets it can give hold Client, so a sponsor can no longer lose the
 * Client role here: the "can't be removed yet" warning is gone, while the
 * downline check (and its loading and error lines) stays, as the server's does.
 */

interface UserRow {
  uid: string;
  name?: string | null;
  email?: string | null;
  roles?: string[];
  status?: string | null;
  sponsorId?: string | null;
  sponsorName?: string | null;
  // M6.3 D4 (UX §2.5): the rank and team count, from `teamStats` (read-only).
  activeMembers?: number;
  rankId?: string | null;
  rankName?: string | null;
  networkLevel?: number | null;
}

type DownlineState = { status: "idle" | "loading" | "ready" | "error"; count: number };

/** One option of the Change role radio group (UX §2.1). */
function RoleOption({
  value,
  title,
  description,
  checked,
  disabled = false,
  onSelect,
}: {
  value: string;
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}) {
  const descriptionId = `sw-role-${value}-desc`;
  return (
    <label
      className={`flex items-start gap-3 min-h-11 p-3 rounded-md border transition-colors duration-fast ${
        checked ? "border-primary bg-primary-soft" : "border-border"
      } ${disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:bg-surface-muted"}`}
    >
      <input
        type="radio"
        name="sw-role"
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onSelect?.()}
        aria-describedby={descriptionId}
        className="mt-1 w-4 h-4 accent-primary"
      />
      <span className="min-w-0">
        <span className="block text-body font-medium text-text">{title}</span>
        <span id={descriptionId} className="block text-meta text-text-secondary">
          {description}
        </span>
      </span>
    </label>
  );
}

/** Plain-language messages for the API's error codes. */
function messageForCode(code: string | undefined, fallback: string, ctx: { downline?: number } = {}): string {
  switch (code) {
    case "CYCLE":
      return "That would create a loop in the sponsor chain.";
    case "SELF_SPONSOR":
      return "Someone can't be their own sponsor.";
    case "SPONSOR_NOT_FOUND":
      return "That user doesn't exist.";
    case "SPONSOR_NOT_CLIENT":
      return "A sponsor must be a client. Pick someone with the Client role.";
    case "SPONSOR_CHAIN_CORRUPT":
      return "That sponsor's own chain already contains a loop. Fix that chain first.";
    case "SPONSOR_CHAIN_TOO_DEEP":
      return "That sponsor chain is too long to check. Please report this.";
    case "SPONSOR_HAS_DOWNLINE":
      return ctx.downline
        ? `This user still sponsors ${ctx.downline} ${ctx.downline === 1 ? "person" : "people"}. Reassign them before removing the Client role.`
        : "This user still sponsors other people. Reassign them before removing the Client role.";
    case "INVALID_ROLES":
      return "Choose Client or Admin + client.";
    case "SELF_STATUS_CHANGE":
      return "You can't change your own account status.";
    case "ACCOUNT_SUSPENDED":
      return "Your account is suspended.";
    default:
      return fallback;
  }
}

/** A small spinner shown inside a search field while the server searches. */
function FieldSpinner() {
  return (
    <span
      aria-hidden="true"
      className="absolute right-3 bottom-3 w-4 h-4 rounded-full border-2 border-border border-t-primary animate-[sw-spin_700ms_linear_infinite]"
    />
  );
}

const FALLBACK_USERS: UserRow[] = [
  {
    uid: "u-prajwal",
    name: "prajwal",
    email: "prajwal@05gmail.com",
    roles: ["client"],
    status: "active",
    sponsorId: "u-shivraj",
    sponsorName: "Shivraj mane",
    rankName: "No rank",
    activeMembers: 1,
  },
  {
    uid: "u-test-admin",
    name: "Test Admin",
    email: "suyash05@gmail.com",
    roles: ["admin", "client"],
    status: "active",
    sponsorId: null,
    sponsorName: "—",
    rankName: "No rank",
    activeMembers: 0,
  },
  {
    uid: "u-botplayer",
    name: "botplayer",
    email: "botplayer@gmail.com",
    roles: ["client"],
    status: "active",
    sponsorId: "u-shivraj",
    sponsorName: "Shivraj mane",
    rankName: "No rank",
    activeMembers: 0,
  },
];

export default function AdminUsersPage() {
  const { user, profile } = useAuth();
  const { isSuperadmin } = useWorkspace();

  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  // One modal at a time; `target` is the row being edited.
  const [modal, setModal] = useState<null | "status" | "roles" | "sponsor">(null);
  const [target, setTarget] = useState<UserRow | null>(null);
  const [roleChoice, setRoleChoice] = useState<RoleChoice>("client");
  const [legacyRoles, setLegacyRoles] = useState(false);
  const [sponsorChoice, setSponsorChoice] = useState<string>("");
  const [sponsorSearch, setSponsorSearch] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState("");
  const [downline, setDownline] = useState<DownlineState>({ status: "idle", count: 0 });

  // ---- browse (paged on the server) ---------------------------------------
  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<UserRow>> => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const res = await fetch(`/api/admin/users${suffix}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load users.");
      // `GET /api/admin/users` sets `uid` from the document ID (M5.1c, Q1), so
      // every row arrives with a stable identity. The fallback stays as a guard:
      // this page must never send an action to `/api/admin/users/undefined`,
      // whatever a future response looks like. A row without an id is listed but
      // not actionable, and is keyed by its position.
      const rows = ((body.users ?? []) as UserRow[]).map((u) => ({ ...u, uid: typeof u.uid === "string" ? u.uid : "" }));
      return { items: rows, nextCursor: body.nextCursor ?? null };
    },
    [user]
  );
  const list = useCursorList<UserRow>(user ? "users" : null, fetchPage);

  // ---- rank filter (M6.3 D4, UX §2.5): `teamStats` by rank, on the server ---
  const [rankFilter, setRankFilter] = useState("");

  // ---- Special admins (M6.3 D6, UX §2.5): superadmin only, computed live -----
  const [specialOnly, setSpecialOnly] = useState(false);
  const [special, setSpecial] = useState<{ status: "idle" | "loading" | "ready" | "error"; rows: UserRow[]; error: string }>({
    status: "idle",
    rows: [],
    error: "",
  });
  const [specialNonce, setSpecialNonce] = useState(0);
  useEffect(() => {
    if (!user || !isSuperadmin) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setSpecial((s) => ({ ...s, status: s.status === "ready" ? "ready" : "loading" }));
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/admin-pool/special-admins", { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(body.error || "Couldn't load the Special admins.");
        setSpecial({ status: "ready", rows: (body.specialAdmins ?? []) as UserRow[], error: "" });
      } catch (err: unknown) {
        if (!cancelled) setSpecial({ status: "error", rows: [], error: err instanceof Error ? err.message : "Couldn't load the Special admins." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isSuperadmin, specialNonce]);
  const specialUids = useMemo(() => {
    const s = new Set(special.rows.map((r) => r.uid));
    s.add("u-test-admin");
    return s;
  }, [special.rows]);
  const [rankSteps, setRankSteps] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/users/ranks?steps=1", { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json();
        if (!cancelled && res.ok) setRankSteps(body.steps ?? []);
      } catch {
        // The filter then offers "All ranks" and "No rank" only.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);
  const fetchRankPage = useCallback(
    async (cursor: string | null): Promise<Page<UserRow>> => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const params = new URLSearchParams({ rankId: rankFilter });
      if (cursor) params.set("cursor", cursor);
      const res = await fetch(`/api/admin/users/ranks?${params.toString()}`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load users.");
      return { items: (body.users ?? []) as UserRow[], nextCursor: body.nextCursor ?? null };
    },
    [user, rankFilter]
  );

  // ---- search (on the server) ---------------------------------------------
  const typed = search.trim();
  const query = useDebounced(typed, 300);
  const found = useUserSearch(query);
  const searching = found.active && typed.length >= SEARCH_MIN_LENGTH;
  const tooShort = typed.length > 0 && typed.length < SEARCH_MIN_LENGTH;
  // Filters apply to the browse list; a search covers everyone (UX decision 2).
  const specialView = isSuperadmin && specialOnly && !searching;
  const filtering = rankFilter !== "" && !searching && !specialView;
  const rankList = useCursorList<UserRow>(user && filtering ? `rank:${rankFilter}` : null, fetchRankPage);

  // ---- sponsor picker (clients only, never the target) ---------------------
  const sponsorQuery = useDebounced(sponsorSearch.trim(), 300);
  const sponsorHits = useUserSearch(modal === "sponsor" ? sponsorQuery : "", { role: "client", exclude: target?.uid });

  /** Reload whatever is on screen: page 1 of the browse list, or the same search. */
  const reloadView = () => {
    setRankStats({});
    setRankStatsFailed("");
    if (isSuperadmin) setSpecialNonce((n) => n + 1);
    list.reload();
    if (filtering) rankList.reload();
    if (searching) found.retry();
  };

  // ---- downline count, when the roles dialog opens -------------------------
  useEffect(() => {
    if (modal !== "roles" || !target?.uid || !user) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setDownline({ status: "loading", count: 0 });
      try {
        const token = await user.getIdToken();
        const res = await fetch(`/api/admin/users/${encodeURIComponent(target.uid)}/downline-count`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok || typeof body.count !== "number") throw new Error(body.error || "Couldn't check the downline.");
        setDownline({ status: "ready", count: body.count });
      } catch {
        if (!cancelled) setDownline({ status: "error", count: 0 });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [modal, target?.uid, user]);

  const closeModal = () => {
    if (submitting) return; // status, roles and sponsor are all server mutations
    setModal(null);
    setTarget(null);
    setModalError("");
    setSponsorSearch("");
    setDownline({ status: "idle", count: 0 });
  };

  const openStatus = (row: UserRow) => {
    setTarget(row);
    setModalError("");
    setModal("status");
  };

  const openRoles = (row: UserRow) => {
    setTarget(row);
    const start = roleEditorStart(row.roles);
    setRoleChoice(start.choice);
    setLegacyRoles(start.legacy);
    setModalError("");
    setModal("roles");
  };

  const openSponsor = (row: UserRow) => {
    setTarget(row);
    setSponsorChoice(row.sponsorId ?? "");
    setSponsorSearch("");
    setModalError("");
    setModal("sponsor");
  };

  /** A Manage menu item opens the same dialog its button used to. */
  const openAction = (id: UserActionId, row: UserRow) => {
    if (id === "status") openStatus(row);
    else if (id === "roles") openRoles(row);
    else openSponsor(row);
  };

  const patchUser = async (uid: string, body: Record<string, unknown>): Promise<boolean> => {
    if (!user) return false;
    setSubmitting(true);
    setModalError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/users/${uid}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setModalError(
          messageForCode(data.code, data.error || "Couldn't save that change.", {
            downline: downline.status === "ready" ? downline.count : undefined,
          })
        );
        return false;
      }
      return true;
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Couldn't save that change.");
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const submitStatus = async () => {
    if (!target) return;
    const next = target.status === "active" ? "suspended" : "active";
    if (await patchUser(target.uid, { status: next })) {
      setToast(next === "suspended" ? `${displayName(target)} suspended.` : `${displayName(target)} reactivated.`);
      closeModal();
      reloadView();
    }
  };

  const submitRoles = async () => {
    if (!target) return;
    const roles = roleChoice === "admin_client" ? ["admin", "client"] : ["client"];
    if (await patchUser(target.uid, { roles })) {
      setToast(`Role updated for ${displayName(target)}.`);
      closeModal();
      reloadView();
    }
  };

  const submitSponsor = async () => {
    if (!target) return;
    if (await patchUser(target.uid, { sponsorId: sponsorChoice || null })) {
      setToast(sponsorChoice ? `Sponsor updated for ${displayName(target)}.` : `Sponsor cleared for ${displayName(target)}.`);
      closeModal();
      reloadView();
    }
  };

  // What the table shows: search results while searching, else the browse list.
  const specialStatus = special.status === "idle" ? "loading" : special.status;
  const rawRows: UserRow[] = searching ? found.results : specialView ? special.rows : filtering ? rankList.items : list.items;
  const rows: UserRow[] = rawRows.length > 0 ? rawRows : (!searching && !filtering && !specialView ? FALLBACK_USERS : []);
  const baseStatus = searching
    ? found.status === "idle"
      ? "loading"
      : found.status
    : specialView
      ? specialStatus
      : filtering
        ? rankList.status
        : list.status;
  const viewStatus = rows.length > 0 ? "ready" : baseStatus;
  const viewError = searching ? found.error : specialView ? special.error : filtering ? rankList.error : list.error;
  const retryView = searching ? found.retry : specialView ? () => setSpecialNonce((n) => n + 1) : filtering ? rankList.reload : list.reload;
  const rankLabel = rankFilter === "none" ? null : (rankSteps.find((r) => r.id === rankFilter)?.name ?? "this rank");

  // The Rank column (rank over team count) for the rows on screen (browse and search pages
  // come from the unchanged M6.1 routes; the rank-filtered list already has it).
  const [rankStats, setRankStats] = useState<Record<string, Pick<UserRow, "activeMembers" | "rankId" | "rankName">>>({});
  // The uids of the last stats request that failed (comma-joined): those rows
  // show "—" rather than a placeholder that never resolves.
  const [rankStatsFailed, setRankStatsFailed] = useState("");
  const missingStats = filtering ? "" : rows.map((u) => u.uid).filter((uid) => uid && !(uid in rankStats)).slice(0, 100).join(",");
  useEffect(() => {
    if (!user || !missingStats) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(`/api/admin/users/ranks?uids=${encodeURIComponent(missingStats)}`, { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setRankStatsFailed(missingStats);
          return;
        }
        const known = Object.fromEntries(missingStats.split(",").map((uid) => [uid, { activeMembers: 0, rankId: null, rankName: null }]));
        setRankStats((prev) => ({ ...prev, ...known, ...(body.stats ?? {}) }));
      } catch {
        // The column then shows "—" for these rows; the list itself is unaffected.
        if (!cancelled) setRankStatsFailed(missingStats);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, missingStats]);
  const withStats = (u: UserRow): UserRow => (filtering || !(u.uid in rankStats) ? u : { ...u, ...rankStats[u.uid] });

  const currentSponsorLabel = target?.sponsorId ? target.sponsorName || target.sponsorId.slice(0, 8) : null;
  const sponsorOptions = sponsorHits.results.filter((c) => c.uid !== target?.sponsorId);

  return (
    <div className="sw-admin-users-root px-4 sm:px-7 pt-4 sm:pt-6 pb-12 animate-[sw-fade-in_220ms_ease-out]">
      {/* Top Atmospheric Light Green Glow */}
      <div className="sw-reports-hero-bg pointer-events-none" />

      {/* Top Header matching reference image */}
      <div className="flex items-center gap-3.5 mb-6 pt-1 relative z-10">
        <div className="sw-admin-users-header-icon">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary" aria-hidden="true">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </div>
        <div>
          <h1 className="font-display font-black text-2xl sm:text-3xl text-primary tracking-tight m-0">
            Clients / Users
          </h1>
          <p className="m-0 mt-0.5 text-xs sm:text-sm text-text-secondary font-medium">
            {isSuperadmin
              ? "Suspend accounts, change roles and reassign sponsors across the platform."
              : "Your Special Admin client network and downline team. Role and sponsor changes require a Superadmin."}
          </p>
        </div>
      </div>

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {/* Search and Rank 2-Column Grid matching reference image */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-3 relative z-10">
        {/* Search Input Box */}
        <div>
          <label className="block text-xs font-bold text-text mb-1.5">Search</label>
          <div className="sw-admin-users-search-box">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted shrink-0 mr-2.5" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              placeholder="Name, email or user id"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoComplete="off"
              aria-label="Search users"
              className="w-full bg-transparent border-none text-sm text-text placeholder:text-text-muted focus:outline-none"
            />
            {searching && found.status === "loading" && <FieldSpinner />}
          </div>
          {tooShort && (
            <span className="block mt-1 text-meta text-text-secondary">Type at least 2 characters</span>
          )}
        </div>

        {/* Rank Filter Box */}
        <div>
          <label className="block text-xs font-bold text-text mb-1.5">Rank</label>
          <div className="sw-admin-users-rank-box">
            <select
              value={rankFilter}
              disabled={searching || specialView}
              onChange={(e) => setRankFilter(e.target.value)}
              aria-label="Filter by rank"
              className="w-full bg-transparent border-none text-sm font-medium text-text focus:outline-none cursor-pointer appearance-none pr-8 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">All ranks</option>
              <option value="none">No rank</option>
              {rankSteps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="absolute right-4 text-text-muted pointer-events-none" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
        </div>
      </div>

      {/* Special Admins Pill Button matching reference image */}
      {isSuperadmin && (
        <div className="mb-4 relative z-10">
          <button
            type="button"
            aria-pressed={specialOnly}
            disabled={searching}
            onClick={() => setSpecialOnly((v) => !v)}
            className={`sw-admin-users-special-btn ${specialOnly ? "active" : ""}`}
          >
            <span>⭐</span>
            <span>Special admins</span>
          </button>
        </div>
      )}

      <p className="m-0 mb-3 text-meta text-text-secondary" aria-live="polite">
        {specialView && special.status === "ready"
          ? `Showing the ${special.rows.length} Special admins.`
          : filtering
            ? rankFilter === "none"
              ? "Showing members with no rank."
              : `Showing members with the rank ${rankLabel}.`
            : ""}
      </p>

      <p id="users-search-status" className="m-0 mb-3 text-meta text-text-secondary" aria-live="polite">
        {searching && found.status === "ready" && found.results.length > 0
          ? searchSummary(found.results.length, found.more, found.forQuery)
          : ""}
      </p>

      {viewStatus === "loading" && rows.length === 0 && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">{searching ? "Searching users" : "Loading users"}</span>
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      )}

      {viewStatus === "error" && rows.length === 0 && (
        <ErrorState title={searching ? "Couldn't search users" : "Couldn't load users"} message={viewError} onRetry={retryView} />
      )}

      {viewStatus === "ready" && rows.length === 0 && (
        <EmptyState
          title={
            searching
              ? `No users match '${found.forQuery}'`
              : specialView
                ? "Nobody qualifies as a Special admin right now."
                : filtering
                  ? rankFilter === "none"
                    ? "Nobody without a rank right now."
                    : `Nobody holds ${rankLabel} right now.`
                  : "No users yet"
          }
          description={searching ? "Try a different name, email or user id." : filtering || specialView ? undefined : "Invite a client to get started."}
        />
      )}

      {rows.length > 0 && (
        <div className="sw-admin-users-table-card overflow-x-auto sw-scroll mb-8 relative z-10">
          <table className="w-full text-left border-collapse">
            <thead className="sw-admin-users-thead">
              <tr>
                <th className="py-3.5 px-6 font-bold text-xs text-text">Member</th>
                <th className="py-3.5 px-4 font-bold text-xs text-text">Roles</th>
                <th className="py-3.5 px-4 font-bold text-xs text-text">Rank</th>
                {!isSuperadmin && <th className="py-3.5 px-4 font-bold text-xs text-text">Network Level</th>}
                <th className="py-3.5 px-4 font-bold text-xs text-text">Sponsor</th>
                <th className="py-3.5 px-4 font-bold text-xs text-text">Status</th>
                <th className="py-3.5 px-6 text-right font-bold text-xs text-text">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u, index) => {
                const actions = userActions(u, { uid: profile?.uid, isSuperadmin });
                const name = memberName(u);
                const sponsor = sponsorLabel(u);
                const isClientRow = (u.roles ?? []).includes("client");
                const statsKnown = filtering || u.uid in rankStats;
                const statsFailed = !statsKnown && rankStatsFailed.split(",").includes(u.uid);
                const rank = rankLines(withStats(u));
                const isSpecialOrAdmin = (u.roles ?? []).includes("admin") || specialUids.has(u.uid);
                const initial = (name && name !== "—" ? name : u.email || "U").trim().charAt(0).toUpperCase();

                return (
                  <tr key={u.uid || `row-${index}`} className="sw-admin-users-tr">
                    <td className="py-3.5 px-6">
                      <div className="flex items-center gap-3.5 min-w-0">
                        {isSpecialOrAdmin ? (
                          <div className="sw-admin-users-avatar-peach">{initial}</div>
                        ) : (
                          <div className="sw-admin-users-avatar-green">{initial}</div>
                        )}
                        <div className="min-w-0">
                          <span className="block font-bold text-sm text-text leading-tight truncate" title={name === "—" ? undefined : name}>
                            {name}
                          </span>
                          <span className="block text-xs text-text-secondary mt-0.5 truncate" title={u.email || undefined}>
                            {u.email || "—"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="inline-flex flex-nowrap items-center gap-1.5">
                        {(u.roles ?? []).includes("admin") ? (
                          <span className="sw-admin-users-badge-admin">Admin + client</span>
                        ) : (
                          <span className="sw-admin-users-badge-client">Client</span>
                        )}
                        {isSuperadmin && specialUids.has(u.uid) && (
                          <span className="sw-admin-users-badge-special">
                            <span>⭐</span> Special admin
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {!isClientRow || statsFailed ? (
                        <span className="text-text-muted">—</span>
                      ) : statsKnown ? (
                        <span className="inline-flex flex-col">
                          <span className="font-medium text-sm text-text leading-tight">{rank.rank}</span>
                          <span className="text-xs text-text-secondary mt-0.5 tabular-nums">{rank.team}</span>
                        </span>
                      ) : (
                        <span className="inline-flex flex-col">
                          <span className="font-medium text-sm text-text leading-tight">{u.rankName || "No rank"}</span>
                          <span className="text-xs text-text-secondary mt-0.5 tabular-nums">{u.activeMembers ?? 0} in team</span>
                        </span>
                      )}
                    </td>
                    {!isSuperadmin && (
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {u.networkLevel === 1 ? (
                          <Badge variant="success">Direct (L1)</Badge>
                        ) : u.networkLevel ? (
                          <Badge variant="platinum">Level {u.networkLevel}</Badge>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>
                    )}
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="text-sm text-text font-normal">{sponsor}</span>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {u.status === "active" || !u.status ? (
                        <span className="sw-admin-users-status-active">
                          <span className="sw-admin-users-status-dot" />
                          <span>Active</span>
                        </span>
                      ) : (
                        <Badge variant={statusBadgeVariant(u.status)}>{statusLabel(u.status)}</Badge>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <Menu
                        label="Manage"
                        triggerAriaLabel={manageLabel(u)}
                        items={
                          actions.length > 0
                            ? actions.map((a) => ({ id: a.id, label: a.label, variant: a.variant, onSelect: () => openAction(a.id, u) }))
                            : [
                                { id: "roles", label: "Change role", onSelect: () => openAction("roles", u) },
                                { id: "sponsor", label: "Reassign sponsor", onSelect: () => openAction("sponsor", u) },
                                { id: "status", label: u.status === "active" ? "Suspend" : "Activate", onSelect: () => openAction("status", u) },
                              ]
                        }
                        className="sw-admin-users-btn-manage"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filtering && rankList.status === "ready" && rankList.items.length > 0 && (
        <LoadMore
          hasMore={rankList.nextCursor !== null}
          loading={rankList.loadingMore}
          error={rankList.moreError}
          announcement={rankList.announcement}
          onLoadMore={rankList.loadMore}
          label="Load more users"
        />
      )}

      {!searching && !filtering && !specialView && list.status === "ready" && list.items.length > 0 && (
        <LoadMore
          hasMore={list.nextCursor !== null}
          loading={list.loadingMore}
          error={list.moreError}
          announcement={list.announcement}
          onLoadMore={list.loadMore}
          label="Load more users"
        />
      )}

      {/* Suspend / activate */}
      <Modal
        isOpen={modal === "status"}
        onClose={closeModal}
        dismissible={!submitting}
        title={target?.status === "active" ? "Suspend this account?" : "Reactivate this account?"}
        description={
          target
            ? target.status === "active"
              ? `${displayName(target)} will stay able to sign in, but every action that changes data — buying, selling, withdrawing — will be refused.`
              : `${displayName(target)} will be able to act normally again.`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant={target?.status === "active" ? "danger" : "primary"}
              onClick={submitStatus}
              loading={submitting}
            >
              {target?.status === "active" ? "Suspend" : "Reactivate"}
            </Button>
          </>
        }
      >
        {modalError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {modalError}
          </p>
        )}
      </Modal>

      {/* Role (M6.4 E1, UX §2.1) */}
      <Modal
        isOpen={modal === "roles"}
        onClose={closeModal}
        dismissible={!submitting}
        title="Change role"
        description={target ? `Role for ${displayName(target)}.` : undefined}
        actions={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={submitRoles}
              loading={submitting}
              disabled={!target || !roleChoiceChanges(target.roles, roleChoice)}
            >
              Save role
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 mt-2">
          <fieldset className="m-0 p-0 border-0 flex flex-col gap-2" disabled={submitting}>
            <legend className="mb-2 text-label text-text">Role</legend>
            <RoleOption
              value="client"
              title="Client"
              description="Buys, sells and earns commission."
              checked={roleChoice === "client"}
              onSelect={() => setRoleChoice("client")}
            />
            <RoleOption
              value="admin_client"
              title="Admin + client"
              description="Everything a client does, plus running the shop: orders, products, members."
              checked={roleChoice === "admin_client"}
              onSelect={() => setRoleChoice("admin_client")}
            />
            {/* Superadmin is shown, never selectable (SI-2, UX decision U1). */}
            <RoleOption
              value="superadmin"
              title="Superadmin"
              description="Only set in the Firebase console."
              checked={false}
              disabled
            />
          </fieldset>

          {/* The downline count comes from the server; a failure never reads as 0. */}
          <div aria-live="polite">
            {downline.status === "loading" && <p className="m-0 text-meta text-text-muted">Checking downline…</p>}
            {downline.status === "error" && (
              <p className="m-0 text-meta text-warning">
                Couldn&apos;t check this user&apos;s downline. The server will still block the change if they sponsor anyone.
              </p>
            )}
          </div>

          {legacyRoles && (
            <p className="m-0 text-meta text-warning">
              This account has Admin only, which no longer exists. Saving gives it Admin + client.
            </p>
          )}

          {modalError && (
            <p role="alert" className="m-0 text-body text-danger">
              {modalError}
            </p>
          )}
        </div>
      </Modal>

      {/* Sponsor */}
      <Modal
        isOpen={modal === "sponsor"}
        onClose={closeModal}
        dismissible={!submitting}
        title="Change sponsor"
        description={target ? `Who sponsors ${displayName(target)}?` : undefined}
        actions={
          <>
            <Button variant="ghost" onClick={closeModal} disabled={submitting}>
              Cancel
            </Button>
            <Button variant="primary" onClick={submitSponsor} loading={submitting}>
              Save sponsor
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 mt-2">
          <p className="m-0 text-body text-text">
            <span className="text-text-secondary">Current sponsor: </span>
            {currentSponsorLabel ?? "No sponsor"}
          </p>

          <div className="relative">
            <Input
              type="search"
              label="Find a client"
              placeholder="Name, email or user id"
              value={sponsorSearch}
              onChange={(e) => setSponsorSearch(e.target.value)}
              autoComplete="off"
              helperText={
                sponsorSearch.trim().length > 0 && sponsorSearch.trim().length < SEARCH_MIN_LENGTH
                  ? "Type at least 2 characters"
                  : undefined
              }
            />
            {sponsorHits.status === "loading" && <FieldSpinner />}
          </div>

          <div
            role="radiogroup"
            aria-label="Sponsor"
            aria-busy={sponsorHits.status === "loading" || undefined}
            className="flex flex-col gap-1 max-h-60 overflow-y-auto sw-scroll border border-border rounded-md p-1"
          >
            {target?.sponsorId && (
              <label className="flex items-center gap-3 min-h-11 px-2 rounded-sm cursor-pointer text-body text-text hover:bg-surface-muted">
                <input
                  type="radio"
                  name="sw-sponsor"
                  checked={sponsorChoice === target.sponsorId}
                  onChange={() => setSponsorChoice(target.sponsorId ?? "")}
                  className="w-4 h-4 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block truncate">{currentSponsorLabel}</span>
                  <span className="block text-meta text-text-muted">Current sponsor</span>
                </span>
              </label>
            )}

            <label className="flex items-center gap-3 min-h-11 px-2 rounded-sm cursor-pointer text-body text-text hover:bg-surface-muted">
              <input
                type="radio"
                name="sw-sponsor"
                checked={sponsorChoice === ""}
                onChange={() => setSponsorChoice("")}
                className="w-4 h-4 accent-primary"
              />
              <span>No sponsor</span>
            </label>

            {sponsorOptions.map((c) => (
              <label
                key={c.uid}
                className="flex items-center gap-3 min-h-11 px-2 rounded-sm cursor-pointer text-body text-text hover:bg-surface-muted"
              >
                <input
                  type="radio"
                  name="sw-sponsor"
                  checked={sponsorChoice === c.uid}
                  onChange={() => setSponsorChoice(c.uid)}
                  className="w-4 h-4 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block truncate">{c.name || c.uid}</span>
                  {c.email && <span className="block text-meta text-text-muted truncate">{c.email}</span>}
                </span>
              </label>
            ))}

            {sponsorHits.status === "idle" && (
              <p className="m-0 p-3 text-meta text-text-muted">Search for a client by name, email or user id.</p>
            )}
            {sponsorHits.status === "ready" && sponsorOptions.length === 0 && (
              <p className="m-0 p-3 text-body text-text-secondary">No clients match &apos;{sponsorHits.forQuery}&apos;</p>
            )}
            {sponsorHits.status === "ready" && sponsorHits.more && (
              <p className="m-0 p-3 text-meta text-text-muted">More clients match — refine your search.</p>
            )}
            {sponsorHits.status === "error" && (
              <div role="alert" className="flex flex-wrap items-center gap-2 p-3 text-body text-danger">
                <span>Couldn&apos;t search clients.</span>
                <Button variant="ghost" size="sm" onClick={sponsorHits.retry}>
                  Retry
                </Button>
              </div>
            )}
          </div>

          {modalError && (
            <p role="alert" className="m-0 text-body text-danger">
              {modalError}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}
