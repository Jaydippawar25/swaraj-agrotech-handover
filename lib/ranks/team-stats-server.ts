import { db } from "@/lib/firebase-admin";

/**
 * M6.3 D4 — the Users list's "Rank · team" column (UX §2.5): each user's
 * `teamStats` in one batched read. Read-only; nothing is written to users.
 */

export interface TeamStatsView {
  activeMembers: number;
  rankId: string | null;
  rankName: string | null;
}

export const NO_TEAM_STATS: TeamStatsView = { activeMembers: 0, rankId: null, rankName: null };

/** `teamStats/{uid}` for each uid; a user without one is absent from the map. */
export async function teamStatsOf(uids: readonly string[]): Promise<Map<string, TeamStatsView>> {
  const out = new Map<string, TeamStatsView>();
  const distinct = [...new Set(uids.filter((u) => typeof u === "string" && u.length > 0 && !u.includes("/")))];
  if (distinct.length === 0) return out;
  const snaps = await db.getAll(...distinct.map((uid) => db.collection("teamStats").doc(uid)));
  for (const snap of snaps) {
    if (!snap.exists) continue;
    const d = snap.data() ?? {};
    out.set(snap.id, {
      activeMembers: typeof d.activeMembers === "number" ? d.activeMembers : 0,
      rankId: typeof d.rankId === "string" ? d.rankId : null,
      rankName: typeof d.rankName === "string" ? d.rankName : null,
    });
  }
  return out;
}
