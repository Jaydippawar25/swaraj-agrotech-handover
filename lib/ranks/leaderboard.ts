import { nextBand, progressToNext, type Band } from "@/lib/admin-pool/config";

/**
 * M6.4 E5 — the leaderboards' pure rules (plan §1B decision 10, §2.5; SI-33).
 * No Firebase, no React, so the routes, the page and the tests share one copy.
 *
 * - **Names:** first name and last initial, built on the server; the full name
 *   never leaves it (Q12).
 * - **Positions:** competition ranking — tied rows share a position and the
 *   next one skips ("1, 2, 2, 4"); "ahead" counts only strictly more (Q8).
 * - **Progress:** a Special admin board shows the whole percentage of the way
 *   to the next band, from ₹0, floored and at most 99; the top band has none
 *   (Q9). Never rupees.
 * - **Paging:** by page number, 25 rows a page, at most 40 pages (1,000 rows),
 *   because a document-id cursor would expose uids.
 */

export const PAGE_SIZE = 25;
export const MAX_PAGES = 40;
const BOARD_ID_MAX = 128;

/** "Ravi Kumar Sharma" → "Ravi S."; "Ravi" → "Ravi"; empty → "Member". */
export function boardName(name: unknown): string {
  const words = typeof name === "string" ? name.trim().split(/\s+/).filter((w) => w.length > 0) : [];
  if (words.length === 0) return "Member";
  if (words.length === 1) return words[0];
  return `${words[0]} ${Array.from(words[words.length - 1])[0].toUpperCase()}.`;
}

/**
 * Positions for one page of rows sorted by `values` descending. `firstPosition`
 * is the first row's: 1 + the number of rows on the whole board with a
 * strictly greater value. A row equal to the one before shares its position;
 * otherwise every row before it is greater, so its position is its place.
 */
export function pagePositions(values: readonly number[], offset: number, firstPosition: number): number[] {
  const out: number[] = [];
  values.forEach((v, i) => {
    if (i === 0) out.push(firstPosition);
    else out.push(v === values[i - 1] ? out[i - 1] : offset + i + 1);
  });
  return out;
}

/** Competition positions for a whole sorted list (for tests and small boards). */
export function competitionPositions(values: readonly number[]): number[] {
  return pagePositions(values, 0, 1);
}

/** A board row's progress to the band above `bandId`, or null in the top band. */
export function boardProgressPct(chainSalesPaise: number, bandId: string, bands: readonly Band[]): number | null {
  return progressToNext(chainSalesPaise, nextBand({ id: bandId as Band["id"] }, bands));
}

/** `?page=`: absent → 1; otherwise a whole number from 1 to 40, or null (400). */
export function parsePage(raw: string | null): number | null {
  if (raw === null) return 1;
  if (!/^[1-9][0-9]{0,2}$/.test(raw)) return null;
  const page = Number(raw);
  return page <= MAX_PAGES ? page : null;
}

/** `?rankId=` / `?bandId=`: absent → undefined; a plausible document id; or null (400). */
export function parseBoardId(raw: string | null): string | undefined | null {
  if (raw === null) return undefined;
  return raw.length > 0 && raw.length <= BOARD_ID_MAX && !raw.includes("/") ? raw : null;
}

/** The offset of a page's first row. */
export const pageOffset = (page: number) => (page - 1) * PAGE_SIZE;

// ---- the page's copy (UX §2.7) ------------------------------------------------

const n = (v: number) => v.toLocaleString("en-IN");
const members = (v: number) => `${n(v)} ${v === 1 ? "member" : "members"}`;

/** The caller's own place on a client board, as the route's `me` sends it. */
export interface ClientMe {
  rankId: string | null;
  rankName: string | null;
  position: number | null;
  ahead: number | null;
  activeMembers: number;
  next: { name: string; toGo: number } | null;
}

/** The caller's own place on a Special admin board, as the route's `me` sends it. */
export interface BandMe {
  bandId: string | null;
  bandName: string | null;
  position: number | null;
  ahead: number | null;
  count: number | null;
  nextBandName: string | null;
  progressPct: number | null;
}

/** "Your position" lines for a client board; no rank yet → the one line to the first rank. */
export function clientCardLines(me: ClientMe): string[] {
  const toNext = me.next ? `${n(me.next.toGo)} more active ${me.next.toGo === 1 ? "member" : "members"} to reach ${me.next.name}` : null;
  if (me.rankId === null || me.position === null || me.ahead === null) {
    return [toNext ? `You don't have a rank yet. ${toNext}.` : "Ranks haven't been set up yet."];
  }
  return [`You're #${n(me.position)} in ${me.rankName ?? "your rank"}`, `${n(me.ahead)} ahead of you`, toNext ?? "You're at the top rank."];
}

/** "Your position" lines for a Special admin board; empty for someone not on one. */
export function bandCardLines(me: BandMe): string[] {
  if (me.bandId === null || me.position === null || me.ahead === null) return [];
  return [
    `You're #${n(me.position)} in ${me.bandName ?? "your band"}`,
    `${n(me.ahead)} ahead of you`,
    me.progressPct !== null && me.nextBandName ? `${me.progressPct}% of the way to ${me.nextBandName}` : "You're in the top band.",
  ];
}

/** A row's figure: "{n} members", or "{p}% to {next band}" / "Top band". */
export function rowFigure(row: { activeMembers?: number; progressPct?: number | null }, nextBandName: string | null): string {
  if (typeof row.activeMembers === "number") return members(row.activeMembers);
  return row.progressPct === null || row.progressPct === undefined || !nextBandName ? "Top band" : `${row.progressPct}% to ${nextBandName}`;
}
