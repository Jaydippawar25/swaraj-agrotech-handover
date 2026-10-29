import { db } from "@/lib/firebase-admin";
import { isSpecialAdmin, type PoolSettings } from "@/lib/admin-pool/config";
import { chainSalesFrom } from "@/lib/admin-pool/special-admins-server";
import { MAX_PAGES, PAGE_SIZE, boardName, pageOffset, pagePositions } from "@/lib/ranks/leaderboard";

/**
 * M6.4 E5 — the leaderboard queries on the server (plan §2.5; SI-33), shared
 * by the two board routes and `/api/me/rank`'s position line (UX §2.10).
 *
 * Every row is built here from `teamStats` (server-only); what leaves is a
 * position, the board name, one figure for the route to turn into a count or
 * a percentage, and whether it is the caller — never a document id. The board
 * query and its "ahead" count are the four `teamStats` indexes
 * (`firestore.indexes.json`): the page orders by the figure descending, the
 * count filters on it with `>`.
 */

export type BoardKind = "ranks" | "bands";

const SHAPE = {
  ranks: { board: "boardRankId", figure: "activeMembers" },
  bands: { board: "boardBandId", figure: "chainSalesPaise" },
} as const;

const stats = () => db.collection("teamStats");
const whole = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);

export interface BoardRow {
  position: number;
  name: string;
  /** Active members (ranks) or chain sales (bands): never sent as it is for a band. */
  figure: number;
  you: boolean;
}

export interface BoardPage {
  rows: BoardRow[];
  hasMore: boolean;
  /** Page 40 is full and more follow: "Showing the top 1,000". */
  truncated: boolean;
}

/** Members on board `boardId` with a figure strictly above `value` (Q8: "ahead"). */
export async function countAhead(kind: BoardKind, boardId: string, value: number): Promise<number> {
  const { board, figure } = SHAPE[kind];
  return (await stats().where(board, "==", boardId).where(figure, ">", value).count().get()).data().count;
}

/** Everyone on board `boardId`. */
export async function countBoard(kind: BoardKind, boardId: string): Promise<number> {
  return (await stats().where(SHAPE[kind].board, "==", boardId).count().get()).data().count;
}

/** One page of a board, 25 rows, by the figure descending; ties keep the query's stable order. */
export async function readBoardPage(kind: BoardKind, boardId: string, page: number, callerUid: string): Promise<BoardPage> {
  const { board, figure } = SHAPE[kind];
  const offset = pageOffset(page);
  const snap = await stats()
    .where(board, "==", boardId)
    .orderBy(figure, "desc")
    .offset(offset)
    .limit(PAGE_SIZE + 1)
    .select("displayName", figure)
    .get();
  const docs = snap.docs.slice(0, PAGE_SIZE);
  const more = snap.docs.length > PAGE_SIZE;
  const values = docs.map((d) => whole(d.get(figure)));
  const first = page === 1 || docs.length === 0 ? 1 : 1 + (await countAhead(kind, boardId, values[0]));
  const positions = pagePositions(values, offset, first);
  return {
    rows: docs.map((d, i) => {
      const stored = d.get("displayName");
      return {
        position: positions[i],
        name: typeof stored === "string" && stored.trim().length > 0 ? stored : boardName(null),
        figure: values[i],
        you: d.id === callerUid,
      };
    }),
    hasMore: more && page < MAX_PAGES,
    truncated: more && page >= MAX_PAGES,
  };
}

/** The caller's own place on their board, from their `teamStats`: null when they aren't on one. */
export async function ownPlace(
  kind: BoardKind,
  data: FirebaseFirestore.DocumentData | undefined
): Promise<{ boardId: string; position: number; ahead: number; figure: number } | null> {
  const { board, figure } = SHAPE[kind];
  const boardId = data?.[board];
  if (typeof boardId !== "string" || boardId.length === 0) return null;
  const value = whole(data?.[figure]);
  const ahead = await countAhead(kind, boardId, value);
  return { boardId, position: ahead + 1, ahead, figure: value };
}

/** Q7: the Special admin boards are for Special admins (live, decision 2) and the superadmin. */
export function canSeeSpecialBoards(
  uid: string,
  profile: { roles?: unknown; status?: unknown },
  data: FirebaseFirestore.DocumentData | undefined,
  settings: PoolSettings,
  fy: string
): boolean {
  if (Array.isArray(profile.roles) && profile.roles.includes("superadmin")) return true;
  return isSpecialAdmin(uid, profile, chainSalesFrom(data, fy), settings).eligible;
}
