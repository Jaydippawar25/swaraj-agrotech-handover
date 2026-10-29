"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Skeleton } from "@/components/ui/Skeleton";
import { LoadMore } from "@/components/lists/LoadMore";
import { TimeAgo } from "@/components/ranks/RankBits";
import { BoardTabs, ChipRow, LeaderboardList, YourPositionCard, type BoardKey, type ListRow } from "@/components/ranks/LeaderboardList";
import { MAX_PAGES, PAGE_SIZE, bandCardLines, clientCardLines, rowFigure, type BandMe, type ClientMe } from "@/lib/ranks/leaderboard";

/**
 * `/store/rank/leaderboard` — the leaderboards (M6.4 E5, UX §2.7; decision 10).
 *
 * A sub-page of Rank (the Rank nav item stays highlighted, U5). "Client ranks"
 * for every active client; "Special admin bands" only for Special admins (Q7),
 * opened by `?board=special` (anyone else falls back to client ranks). From
 * `GET /api/me/leaderboards/{ranks,special-admins}`: rows of position, first
 * name and last initial, and a count or a percentage — never an id or a rupee
 * (SI-33). 25 a page with Load more, up to the top 1,000.
 */

const PANEL_ID = "leaderboard-panel";

interface Chip {
  id: string;
  name: string;
}

interface BoardData {
  board: BoardKey;
  chips: Chip[];
  selected: string | null;
  selectedName: string | null;
  nextBandName: string | null;
  rows: ListRow[];
  firstPageSize: number;
  page: number;
  hasMore: boolean;
  truncated: boolean;
  lines: string[];
  computedAt: string | null;
}

type LoadState = { status: "loading" } | { status: "ready"; data: BoardData } | { status: "error"; message: string };

interface RanksResponse {
  ranks: Chip[];
  rankId: string | null;
  rows: Array<{ position: number; name: string; activeMembers: number; you: boolean }>;
  hasMore: boolean;
  truncated: boolean;
  me: ClientMe;
  specialBoards: boolean;
  computedAt: string | null;
}

interface BandsResponse {
  bands: Chip[];
  band: Chip;
  nextBand: { name: string } | null;
  rows: Array<{ position: number; name: string; progressPct: number | null; you: boolean }>;
  hasMore: boolean;
  truncated: boolean;
  me: BandMe;
  computedAt: string | null;
}

class ForbiddenBoard extends Error {}

export default function LeaderboardPage() {
  return (
    <Suspense fallback={<LoadingBoard />}>
      <LeaderboardBody />
    </Suspense>
  );
}

function LoadingBoard() {
  return (
    <div className="w-full max-w-2xl" aria-busy="true">
      <span className="sr-only">Loading the leaderboard</span>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-24 rounded-xl" />
        <div className="flex flex-col gap-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-14 rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

function LeaderboardBody() {
  const { user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [board, setBoard] = useState<BoardKey>(searchParams.get("board") === "special" ? "special" : "ranks");
  const [chip, setChip] = useState<string | undefined>(undefined);
  const [canSpecial, setCanSpecial] = useState(false);
  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [more, setMore] = useState({ loading: false, error: "", announcement: "" });
  // The chips stay while the next board loads; the pressed one moves at once.
  const [chipBar, setChipBar] = useState<{ board: BoardKey; chips: Chip[]; selected: string | null } | null>(null);
  const requestId = useRef(0);

  const fetchPage = useCallback(
    async (which: BoardKey, chipId: string | undefined, page: number): Promise<BoardData> => {
      if (!user) throw new Error("Sign in again to see the leaderboard.");
      const token = await user.getIdToken();
      const params = new URLSearchParams({ page: String(page) });
      if (chipId) params.set(which === "ranks" ? "rankId" : "bandId", chipId);
      const path = which === "ranks" ? "ranks" : "special-admins";
      const res = await fetch(`/api/me/leaderboards/${path}?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json();
      if (res.status === 403 && which === "special") throw new ForbiddenBoard();
      if (!res.ok) throw new Error(body.error || "Couldn't load the leaderboard.");

      if (which === "ranks") {
        const b = body as RanksResponse;
        setCanSpecial(b.specialBoards);
        return {
          board: "ranks",
          chips: b.ranks,
          selected: b.rankId,
          selectedName: b.ranks.find((r) => r.id === b.rankId)?.name ?? null,
          nextBandName: null,
          rows: b.rows.map((r) => ({ position: r.position, name: r.name, figure: rowFigure(r, null), you: r.you })),
          firstPageSize: PAGE_SIZE,
          page,
          hasMore: b.hasMore,
          truncated: b.truncated,
          lines: clientCardLines(b.me),
          computedAt: b.computedAt,
        };
      }
      const b = body as BandsResponse;
      setCanSpecial(true);
      const nextBandName = b.nextBand?.name ?? null;
      return {
        board: "special",
        chips: b.bands,
        selected: b.band.id,
        selectedName: b.band.name,
        nextBandName,
        rows: b.rows.map((r) => ({ position: r.position, name: r.name, figure: rowFigure(r, nextBandName), you: r.you })),
        firstPageSize: PAGE_SIZE,
        page,
        hasMore: b.hasMore,
        truncated: b.truncated,
        lines: bandCardLines(b.me),
        computedAt: b.computedAt,
      };
    },
    [user]
  );

  const loadFirst = useCallback(
    async (which: BoardKey, chipId: string | undefined) => {
      const id = ++requestId.current;
      setLoad({ status: "loading" });
      setMore({ loading: false, error: "", announcement: "" });
      try {
        const data = await fetchPage(which, chipId, 1);
        if (id !== requestId.current) return;
        setLoad({ status: "ready", data });
        setChipBar({ board: data.board, chips: data.chips, selected: data.selected });
      } catch (err: unknown) {
        if (id !== requestId.current) return;
        if (err instanceof ForbiddenBoard) {
          // UX §2.7: not a Special admin — back to the client boards.
          setCanSpecial(false);
          setBoard("ranks");
          setChip(undefined);
          router.replace("/store/rank/leaderboard", { scroll: false });
          return;
        }
        setLoad({ status: "error", message: err instanceof Error ? err.message : "Couldn't load the leaderboard." });
      }
    },
    [fetchPage, router]
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await loadFirst(board, chip);
    })();
    return () => {
      cancelled = true;
    };
  }, [loadFirst, board, chip]);

  const changeBoard = (next: BoardKey) => {
    if (next === board) return;
    setBoard(next);
    setChip(undefined);
    router.replace(next === "special" ? "/store/rank/leaderboard?board=special" : "/store/rank/leaderboard", { scroll: false });
  };

  const loadMore = async () => {
    if (load.status !== "ready" || more.loading) return;
    const current = load.data;
    const id = requestId.current;
    setMore({ loading: true, error: "", announcement: "" });
    try {
      const next = await fetchPage(current.board, current.selected ?? undefined, current.page + 1);
      if (id !== requestId.current) return;
      setLoad({
        status: "ready",
        data: { ...next, rows: [...current.rows, ...next.rows], firstPageSize: current.firstPageSize },
      });
      setMore({ loading: false, error: "", announcement: `${next.rows.length} more shown` });
    } catch (err: unknown) {
      if (id !== requestId.current) return;
      setMore({ loading: false, error: err instanceof Error ? err.message : "Couldn't load more.", announcement: "" });
    }
  };

  const boards: BoardKey[] = canSpecial ? ["ranks", "special"] : ["ranks"];
  const data = load.status === "ready" ? load.data : null;

  return (
    <div className="w-full max-w-2xl">
      <PageHeader
        title="Leaderboard"
        description={
          data ? (
            <>
              Updated <TimeAgo iso={data.computedAt} />
            </>
          ) : (
            "Where you stand among everyone at your rank."
          )
        }
      />

      <div className="flex flex-col gap-4">
        <BoardTabs value={board} boards={boards} panelId={PANEL_ID} onChange={changeBoard} />

        <div id={PANEL_ID} role="tabpanel" aria-labelledby={`board-tab-${board}`} className="flex flex-col gap-4">
          {chipBar && chipBar.board === board && chipBar.chips.length > 0 && (
            <ChipRow
              label={board === "ranks" ? "Ranks" : "Bands"}
              chips={chipBar.chips}
              selected={chipBar.selected}
              onSelect={(id) => {
                if (id === chipBar.selected) return;
                setChipBar({ ...chipBar, selected: id });
                setChip(id);
              }}
            />
          )}

          {load.status === "loading" && <LoadingBoard />}

          {load.status === "error" && (
            <ErrorState title="Couldn't load the leaderboard" message={load.message} onRetry={() => void loadFirst(board, chip)} />
          )}

          {data && (
            <>
              <YourPositionCard lines={data.lines} />
              {data.chips.length === 0 ? (
                <EmptyState title="No ranks yet" description="The Swaraj Agrotech team sets the ranks. Your active members keep counting until then." />
              ) : data.rows.length === 0 ? (
                <EmptyState title={`No one holds ${data.selectedName ?? "this rank"} yet.`} />
              ) : (
                <div>
                  <LeaderboardList key={`${data.board}:${data.selected}`} rows={data.rows} firstPageSize={data.firstPageSize} />
                  {data.truncated ? (
                    <p className="m-0 mt-4 text-center text-meta text-text-muted">
                      Showing the top {(MAX_PAGES * PAGE_SIZE).toLocaleString("en-IN")}.
                    </p>
                  ) : (
                    <LoadMore hasMore={data.hasMore} loading={more.loading} error={more.error} announcement={more.announcement} onLoadMore={() => void loadMore()} />
                  )}
                </div>
              )}
            </>
          )}

          <p className="m-0 text-meta text-text-muted">Names show as first name and last initial.</p>
        </div>
      </div>
    </div>
  );
}
