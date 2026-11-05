"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { Input } from "@/components/ui/Input";
import type { NetworkTreeNode } from "@/app/api/admin/users/tree/route";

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

  const fetchTree = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/users/tree", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load network tree");
      setTreeData(data.tree);
      setTotalCount(data.totalDownlineCount ?? 0);
      setLevelsCount(data.levelsCount ?? 0);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to load network tree");
    } finally {
      setLoading(false);
    }
  }, [user]);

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

  const levelBadge = (level: number) => {
    if (level === 0) return <Badge variant="gold">You (Root)</Badge>;
    if (level === 1) return <Badge variant="success">Direct (L1)</Badge>;
    if (level === 2) return <Badge variant="platinum">Level 2</Badge>;
    if (level === 3) return <Badge variant="silver">Level 3</Badge>;
    return <Badge variant="platinum">Level {level}</Badge>;
  };

  const renderNode = (node: NetworkTreeNode) => {
    const isCollapsed = Boolean(collapsedNodes[node.uid]);
    const hasChildren = node.children && node.children.length > 0;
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
              isRoot
                ? "bg-primary-soft/40 border-primary/40 shadow-sm"
                : selfMatches
                ? "bg-surface border-primary ring-2 ring-primary/20 shadow-md"
                : "bg-surface border-border hover:border-border-strong hover:shadow-xs"
            }
          `}
        >
          <div className="flex items-center gap-3 min-w-0">
            {/* Avatar / Icon */}
            <div
              className={`
                w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0
                ${
                  isRoot
                    ? "bg-primary text-white"
                    : node.level === 1
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                    : "bg-surface-muted text-text-secondary"
                }
              `}
            >
              {isRoot ? "👑" : (node.name[0] || "U").toUpperCase()}
            </div>

            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-text truncate max-w-[200px] sm:max-w-[280px]">
                  {node.name}
                </span>
                {levelBadge(node.level)}
                {node.rankName && (
                  <span className="text-xs px-2 py-0.5 rounded-full bg-surface-muted text-text-secondary font-medium">
                    🏆 {node.rankName}
                  </span>
                )}
                <Badge variant={node.status === "active" ? "success" : "danger"}>
                  {node.status === "active" ? "Active" : "Suspended"}
                </Badge>
              </div>

              <div className="flex items-center gap-2 text-meta text-text-secondary mt-0.5 flex-wrap">
                <span>{node.email || "No email"}</span>
                {node.activeMembers > 0 && (
                  <span>· {node.activeMembers} in team</span>
                )}
                {node.sponsorName && !isRoot && (
                  <span>· Sponsor: {node.sponsorName}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Manage user button if not self */}
            {!isRoot && onManageUser && (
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
                <span>{node.children.length} {node.children.length === 1 ? "downline" : "downlines"}</span>
                <span className="text-xs">{isCollapsed ? "▶" : "▼"}</span>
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
        <Button variant="outline" size="sm" onClick={fetchTree}>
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
      <div className="p-4 sm:p-6 rounded-xl bg-surface-subtle border border-border flex flex-col gap-3 overflow-x-auto">
        {totalCount === 0 && treeData.children.length === 0 ? (
          <div className="text-center py-10 flex flex-col items-center gap-2">
            <div className="w-12 h-12 rounded-full bg-surface-muted flex items-center justify-center text-xl">
              🌱
            </div>
            <p className="text-body font-medium text-text m-0">No network downline members yet</p>
            <p className="text-meta text-text-secondary max-w-sm m-0">
              When clients join with your invite link, they will appear here as your direct and downline network tree!
            </p>
          </div>
        ) : (
          renderNode(filteredTree!)
        )}
      </div>
    </div>
  );
}
