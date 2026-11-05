import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { loadCaller } from "@/lib/server-guards";
import { namesOf } from "@/lib/lists/users-server";

export interface NetworkTreeNode {
  uid: string;
  name: string;
  email: string;
  roles: string[];
  status: string;
  sponsorId: string | null;
  sponsorName: string | null;
  rankName: string | null;
  activeMembers: number;
  level: number;
  children: NetworkTreeNode[];
}

export async function GET(req: NextRequest) {
  try {
    const caller = await loadCaller(req);
    if (!caller.ok) return caller.response;

    const callerRoles = caller.profile.roles;
    const isSuperadmin = callerRoles.includes("superadmin");
    const isAdmin = callerRoles.includes("admin") || isSuperadmin;

    if (!isAdmin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const url = new URL(req.url);
    const requestedRoot = url.searchParams.get("root");

    // An admin + client can only view their own tree starting from themselves.
    // Superadmin can view any user's tree, defaulting to their own or top users.
    const rootUid = isSuperadmin && requestedRoot ? requestedRoot : caller.uid;

    const rootSnap = await db.collection("users").doc(rootUid).get();
    if (!rootSnap.exists) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const rootData = rootSnap.data() ?? {};

    // Get team stats for rank / active members if available
    const rootTeamSnap = await db.collection("teamStats").doc(rootUid).get();
    const rootTeamData = rootTeamSnap.exists ? rootTeamSnap.data() : null;

    // Build tree level by level (L1..L4)
    const MAX_LEVELS = 4;
    const allUids = new Set<string>([rootUid]);
    let currentFrontier = [rootUid];
    const levelMembers: Array<Array<{ id: string; data: FirebaseFirestore.DocumentData }>> = [];

    for (let depth = 0; depth < MAX_LEVELS && currentFrontier.length > 0; depth++) {
      const nextBatch: Array<{ id: string; data: FirebaseFirestore.DocumentData }> = [];
      // Chunk into batches of 30 for Firestore "in" queries
      for (let i = 0; i < currentFrontier.length; i += 30) {
        const batch = currentFrontier.slice(i, i + 30);
        const snap = await db.collection("users").where("sponsorId", "in", batch).get();
        for (const doc of snap.docs) {
          if (!allUids.has(doc.id)) {
            allUids.add(doc.id);
            nextBatch.push({ id: doc.id, data: doc.data() });
          }
        }
      }
      if (nextBatch.length === 0) break;
      levelMembers.push(nextBatch);
      currentFrontier = nextBatch.map((m) => m.id);
    }

    // Resolve sponsor names and team stats for all nodes
    const sponsorIds = [...allUids]
      .map((uid) => (uid === rootUid ? rootData.sponsorId : null))
      .filter((s): s is string => typeof s === "string" && s.length > 0);

    for (const lvl of levelMembers) {
      for (const m of lvl) {
        if (typeof m.data.sponsorId === "string" && m.data.sponsorId.length > 0) {
          sponsorIds.push(m.data.sponsorId);
        }
      }
    }

    const sponsorNames = await namesOf(sponsorIds);

    // Read teamStats for all nodes
    const teamStatsMap = new Map<string, { rankName: string | null; activeMembers: number }>();
    if (rootTeamData) {
      teamStatsMap.set(rootUid, {
        rankName: typeof rootTeamData.rankName === "string" ? rootTeamData.rankName : null,
        activeMembers: typeof rootTeamData.activeMembers === "number" ? rootTeamData.activeMembers : 0,
      });
    }

    const nonRootUids = [...allUids].filter((id) => id !== rootUid);
    for (let i = 0; i < nonRootUids.length; i += 100) {
      const batch = nonRootUids.slice(i, i + 100);
      const snaps = await db.getAll(...batch.map((id) => db.collection("teamStats").doc(id)));
      for (const snap of snaps) {
        if (snap.exists) {
          const d = snap.data();
          teamStatsMap.set(snap.id, {
            rankName: typeof d?.rankName === "string" ? d.rankName : null,
            activeMembers: typeof d?.activeMembers === "number" ? d.activeMembers : 0,
          });
        }
      }
    }

    // Assemble map of node by UID
    const nodeMap = new Map<string, NetworkTreeNode>();

    const rootNode: NetworkTreeNode = {
      uid: rootUid,
      name: typeof rootData.name === "string" ? rootData.name : "You (Admin)",
      email: typeof rootData.email === "string" ? rootData.email : "",
      roles: Array.isArray(rootData.roles) ? rootData.roles : [],
      status: typeof rootData.status === "string" ? rootData.status : "active",
      sponsorId: typeof rootData.sponsorId === "string" ? rootData.sponsorId : null,
      sponsorName: typeof rootData.sponsorId === "string" ? (sponsorNames.get(rootData.sponsorId) ?? null) : null,
      rankName: teamStatsMap.get(rootUid)?.rankName ?? null,
      activeMembers: teamStatsMap.get(rootUid)?.activeMembers ?? 0,
      level: 0,
      children: [],
    };
    nodeMap.set(rootUid, rootNode);

    // Create tree nodes level by level
    levelMembers.forEach((lvl, depth) => {
      const currentLevel = depth + 1;
      for (const m of lvl) {
        const d = m.data;
        const stats = teamStatsMap.get(m.id);
        const node: NetworkTreeNode = {
          uid: m.id,
          name: typeof d.name === "string" && d.name.trim().length > 0 ? d.name.trim() : "Unnamed Member",
          email: typeof d.email === "string" ? d.email : "",
          roles: Array.isArray(d.roles) ? d.roles : ["client"],
          status: typeof d.status === "string" ? d.status : "active",
          sponsorId: typeof d.sponsorId === "string" ? d.sponsorId : null,
          sponsorName: typeof d.sponsorId === "string" ? (sponsorNames.get(d.sponsorId) ?? null) : null,
          rankName: stats?.rankName ?? null,
          activeMembers: stats?.activeMembers ?? 0,
          level: currentLevel,
          children: [],
        };
        nodeMap.set(m.id, node);
      }
    });

    // Link children to their parent
    levelMembers.forEach((lvl) => {
      for (const m of lvl) {
        const node = nodeMap.get(m.id);
        if (!node || !node.sponsorId) continue;
        const parent = nodeMap.get(node.sponsorId);
        if (parent) {
          parent.children.push(node);
        }
      }
    });

    const totalDownlineCount = allUids.size - 1;

    return NextResponse.json({
      tree: rootNode,
      totalDownlineCount,
      levelsCount: levelMembers.length,
    });
  } catch (error: unknown) {
    console.error("GET /api/admin/users/tree error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
