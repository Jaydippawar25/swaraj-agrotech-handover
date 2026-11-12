"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { LinkButton } from "@/components/ui/LinkButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { Input } from "@/components/ui/Input";
import type { NetworkTreeNode, SponsorOption } from "@/app/api/admin/users/tree/route";

interface NetworkTreeViewerProps {
  onManageUser?: (user: { uid: string; name: string; email: string; status: string }) => void;
}

function nodeMatchesSearch(node: NetworkTreeNode, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  const selfMatch =
    node.name.toLowerCase().includes(q) ||
    node.email.toLowerCase().includes(q) ||
    node.uid.toLowerCase().includes(q) ||
    (node.rankName || "").toLowerCase().includes(q);
  if (selfMatch) return true;
  return node.children.some((child) => nodeMatchesSearch(child, query));
}

export function NetworkTreeViewer({ onManageUser }: NetworkTreeViewerProps) {
  const { user } = useAuth();
  const [treeData, setTreeData] = useState<NetworkTreeNode | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [levelsCount, setLevelsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>({});
  const [isSuperadmin, setIsSuperadmin] = useState(false);
  const [sponsorsList, setSponsorsList] = useState<SponsorOption[]>([]);
  const [selectedRoot, setSelectedRoot] = useState("all");

  const fetchTree = useCallback(
    async (rootUid?: string) => {
      if (!user) return;
      setLoading(true);
      setError("");
      try {
        const token = await user.getIdToken();
        const rootParam = rootUid && rootUid !== "all" ? `?root=${encodeURIComponent(rootUid)}` : "";
        const res = await fetch(`/api/admin/users/tree${rootParam}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load network tree");
        setTreeData(data.tree);
        setTotalCount(data.totalDownlineCount ?? 0);
        setLevelsCount(data.levelsCount ?? 0);
        setIsSuperadmin(Boolean(data.isSuperadmin));
        setSponsorsList(Array.isArray(data.sponsorsList) ? data.sponsorsList : []);
        if (data.selectedRoot) setSelectedRoot(data.selectedRoot);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to load network tree");
      } finally {
        setLoading(false);
      }
    },
    [user]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) {
        await fetchTree();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchTree]);

  const toggleCollapse = (uid: string) => {
    setCollapsedNodes((prev) => ({
      ...prev,
      [uid]: !prev[uid],
    }));
  };

  const expandAll = () => setCollapsedNodes({});
  const collapseAll = () => {
    if (!treeData) return;
    const collapsed: Record<string, boolean> = {};
    const traverse = (node: NetworkTreeNode) => {
      if (node.children.length > 0) {
        collapsed[node.uid] = true;
        node.children.forEach(traverse);
      }
    };
    traverse(treeData);
    setCollapsedNodes(collapsed);
  };

  const levelBadge = (level: number, isPlatform: boolean) => {
    if (isPlatform) return <Badge variant="gold">Platform Root</Badge>;
    if (level === 0) return <Badge variant="gold">You (Root)</Badge>;
    if (level === 1) return <Badge variant="success">Direct (L1)</Badge>;
    if (level === 2) return <Badge variant="platinum">Level 2</Badge>;
    if (level === 3) return <Badge variant="silver">Level 3</Badge>;
    return <Badge variant="platinum">Level {level}</Badge>;
  };

  const renderNode = (node: NetworkTreeNode) => {
    const isCollapsed = Boolean(collapsedNodes[node.uid]);
    const hasChildren = node.children && node.children.length > 0;
    const isPlatform = node.uid === "platform-root";
    const isRoot = node.level === 0;

    const query = searchQuery.trim().toLowerCase();
    const selfMatches =
      query.length > 0 &&
      (node.name.toLowerCase().includes(query) ||
        node.email.toLowerCase().includes(query) ||
        node.uid.toLowerCase().includes(query));

    return (
      <div key={node.uid} className="flex flex-col relative">
        <div
          className={`
            flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg border transition-all duration-fast
            ${
              isPlatform
                ? "bg-primary-soft/60 border-primary shadow-xs"
                : isRoot
                ? "bg-primary-soft/40 border-primary/40 shadow-xs"
                : selfMatches
                ? "bg-surface border-primary ring-2 ring-primary/20 shadow-md"
                : "bg-surface border-border hover:border-text-muted hover:shadow-xs"
            }
          `}
        >
          <div className="flex items-center gap-3 min-w-0">
            {/* Avatar / Icon */}
            <div
              className={`
                w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0
                ${
                  isPlatform
                    ? "bg-primary text-primary-fg"
                    : isRoot
                    ? "bg-primary text-primary-fg"
                    : node.level === 1
                    ? "bg-primary-soft text-primary"
                    : "bg-surface-muted text-text-secondary"
                }
              `}
            >
              {isPlatform ? "🏢" : isRoot ? "👑" : (node.name[0] || "U").toUpperCase()}
            </div>

            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-text truncate max-w-[200px] sm:max-w-[280px]">
                  {node.name}
                </span>
                {levelBadge(node.level, isPlatform)}
                {node.rankName && (
                  <span className="text-meta px-2 py-0.5 rounded-full bg-surface-muted text-text-secondary font-medium">
                    🏆 {node.rankName}
                  </span>
                )}
                {!isPlatform && (
                  <Badge variant={node.status === "active" ? "success" : "danger"}>
                    {node.status === "active" ? "Active" : "Suspended"}
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2 text-meta text-text-secondary mt-0.5 flex-wrap">
                <span>{node.email || "No email"}</span>
                {node.activeMembers > 0 && <span>· {node.activeMembers} in team</span>}
                {node.sponsorName && !isRoot && <span>· Sponsor: {node.sponsorName}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Manage user button if not self and not platform */}
            {!isRoot && !isPlatform && onManageUser && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  onManageUser({
                    uid: node.uid,
                    name: node.name,
                    email: node.email,
                    status: node.status,
                  })
                }
              >
                Manage
              </Button>
            )}

            {/* Expand / Collapse toggle for parents */}
            {hasChildren && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => toggleCollapse(node.uid)}
                className="flex items-center gap-1.5 text-meta font-medium px-2.5"
                aria-label={isCollapsed ? "Expand children" : "Collapse children"}
              >
                <span>
                  {node.children.length} {node.children.length === 1 ? "downline" : "downlines"}
                </span>
                <span className="text-meta">{isCollapsed ? "▶" : "▼"}</span>
              </Button>
            )}
          </div>
        </div>

        {/* Child branches */}
        {hasChildren && !isCollapsed && (
          <div className="ml-4 sm:ml-8 pl-4 border-l-2 border-border/80 flex flex-col gap-2.5 mt-2.5 mb-1">
            {node.children
              .filter((c) => nodeMatchesSearch(c, searchQuery))
              .map(renderNode)}
          </div>
        )}
      </div>
    );
  };

  const filteredTree = useMemo(() => {
    if (!treeData) return null;
    return treeData;
  }, [treeData]);

  if (loading) {
    return (
      <div className="flex flex-col gap-3 p-4" aria-busy="true">
        <Skeleton className="h-20 w-full rounded-lg" />
        <div className="ml-6 flex flex-col gap-3">
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-lg bg-surface border border-border flex flex-col items-center justify-center text-center gap-3">
        <p className="text-danger font-medium m-0">{error}</p>
        <Button variant="outline" size="sm" onClick={() => fetchTree(selectedRoot)}>
          Retry
        </Button>
      </div>
    );
  }

  if (!treeData) {
    return (
      <div className="p-8 rounded-lg bg-surface border border-border text-center text-text-secondary">
        No network tree data available.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Tree header metrics & controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-lg bg-surface border border-border">
        <div className="flex items-center gap-4 flex-wrap">
          <div>
            <span className="text-meta text-text-secondary block">Total Network Members</span>
            <strong className="text-title font-semibold text-text">{totalCount}</strong>
          </div>
          <div className="h-8 w-px bg-border" />
          <div>
            <span className="text-meta text-text-secondary block">Tree Depth</span>
            <strong className="text-title font-semibold text-text">{levelsCount} Levels</strong>
          </div>
        </div>

        {/* Superadmin Root / Sponsor selector */}
        {isSuperadmin && sponsorsList.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-meta text-text-secondary whitespace-nowrap font-medium">
              View Network:
            </span>
            <select
              value={selectedRoot}
              onChange={(e) => {
                const newRoot = e.target.value;
                setSelectedRoot(newRoot);
                fetchTree(newRoot);
              }}
              className="h-9 px-3 rounded-md bg-surface border border-border text-body-sm text-text font-medium focus-visible:outline-none focus-visible:shadow-focus-ring cursor-pointer"
            >
              <option value="all">🏢 Entire Platform Tree</option>
              {sponsorsList.map((s) => (
                <option key={s.uid} value={s.uid}>
                  👤 {s.name} ({s.downlineCount} direct {s.downlineCount === 1 ? "downline" : "downlines"})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <div className="w-48 sm:w-64">
            <Input
              type="search"
              placeholder="Search in tree..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-9 text-body-sm"
            />
          </div>
          <Button variant="outline" size="sm" onClick={expandAll}>
            Expand all
          </Button>
          <Button variant="outline" size="sm" onClick={collapseAll}>
            Collapse all
          </Button>
        </div>
      </div>

      {/* Hierarchical tree visualization */}
      <div className="p-4 sm:p-6 rounded-xl bg-surface border border-border flex flex-col gap-3 overflow-x-auto sw-scroll">
        {renderNode(filteredTree!)}

        {/* Friendly empty downline helper for accounts with 0 referrals */}
        {treeData.children.length === 0 && (
          <div className="mt-4 p-8 rounded-xl bg-surface-muted/30 border border-dashed border-border flex flex-col items-center text-center gap-3">
            <div className="w-12 h-12 rounded-full bg-surface-muted flex items-center justify-center text-2xl">
              🌱
            </div>
            <div>
              <h4 className="text-title font-semibold text-text m-0">No downline members yet</h4>
              <p className="text-meta text-text-secondary max-w-md m-0 mt-1">
                When new clients register with your invite link, they will appear here as your direct
                (Level 1) and downline team members.
              </p>
            </div>
            <LinkButton href="/admin/invites" variant="primary" size="sm">
              ✉️ Create Invite Link
            </LinkButton>
          </div>
        )}
      </div>
    </div>
  );
}
