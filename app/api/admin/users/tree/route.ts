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

export interface SponsorOption {
  uid: string;
  name: string;
  email: string;
  downlineCount: number;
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

    // Fetch users and teamStats
    const usersSnap = await db.collection("users").limit(1000).get();
    const teamStatsSnap = await db.collection("teamStats").limit(1000).get();

    const teamStatsMap = new Map<string, { rankName: string | null; activeMembers: number }>();
    teamStatsSnap.forEach((doc) => {
      const d = doc.data();
      teamStatsMap.set(doc.id, {
        rankName: typeof d.rankName === "string" ? d.rankName : null,
        activeMembers: typeof d.activeMembers === "number" ? d.activeMembers : 0,
      });
    });

    const sponsorIdsToResolve: string[] = [];
    usersSnap.forEach((doc) => {
      const d = doc.data();
      if (typeof d.sponsorId === "string" && d.sponsorId.trim().length > 0) {
        sponsorIdsToResolve.push(d.sponsorId.trim());
      }
    });

    const sponsorNames = await namesOf(sponsorIdsToResolve);

    // Create node for each user
    const nodeMap = new Map<string, NetworkTreeNode>();
    usersSnap.forEach((doc) => {
      const d = doc.data();
      const stats = teamStatsMap.get(doc.id);
      const sponsorId =
        typeof d.sponsorId === "string" && d.sponsorId.trim().length > 0
          ? d.sponsorId.trim()
          : null;

      nodeMap.set(doc.id, {
        uid: doc.id,
        name:
          typeof d.name === "string" && d.name.trim().length > 0
            ? d.name.trim()
            : "Unnamed Member",
        email: typeof d.email === "string" ? d.email : "",
        roles: Array.isArray(d.roles) ? d.roles : ["client"],
        status: typeof d.status === "string" ? d.status : "active",
        sponsorId,
        sponsorName: sponsorId ? sponsorNames.get(sponsorId) ?? null : null,
        rankName: stats?.rankName ?? null,
        activeMembers: stats?.activeMembers ?? 0,
        level: 0,
        children: [],
      });
    });

    // Link children to parents
    const childUids = new Set<string>();
    nodeMap.forEach((node) => {
      if (node.sponsorId && nodeMap.has(node.sponsorId) && node.sponsorId !== node.uid) {
        const parent = nodeMap.get(node.sponsorId)!;
        parent.children.push(node);
        childUids.add(node.uid);
      }
    });

    // Build list of all sponsors who have downlines
    const sponsorsList: SponsorOption[] = [];
    nodeMap.forEach((node) => {
      if (node.children.length > 0) {
        sponsorsList.push({
          uid: node.uid,
          name: node.name,
          email: node.email,
          downlineCount: node.children.length,
        });
      }
    });
    sponsorsList.sort((a, b) => b.downlineCount - a.downlineCount);

    let rootNode: NetworkTreeNode;
    let selectedRoot = "all";

    if (!isSuperadmin) {
      // Restricted Admin: Only view their own downline tree starting from caller.uid
      selectedRoot = caller.uid;
      const callerNode = nodeMap.get(caller.uid);
      if (!callerNode) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }
      rootNode = callerNode;
    } else {
      // Superadmin: Can view specific root or entire platform tree
      if (requestedRoot && requestedRoot !== "all") {
        selectedRoot = requestedRoot;
        const requestedNode = nodeMap.get(requestedRoot);
        if (!requestedNode) {
          return NextResponse.json({ error: "Requested user not found" }, { status: 404 });
        }
        rootNode = requestedNode;
      } else {
        selectedRoot = "all";
        // Top-level roots are users who are not children of any other user in the system
        const topRoots = [...nodeMap.values()].filter((node) => !childUids.has(node.uid));

        rootNode = {
          uid: "platform-root",
          name: "Swaraj Agrotech Platform",
          email: "All Platform Networks",
          roles: ["superadmin"],
          status: "active",
          sponsorId: null,
          sponsorName: null,
          rankName: null,
          activeMembers: usersSnap.size,
          level: 0,
          children: topRoots,
        };
      }
    }

    function assignLevels(node: NetworkTreeNode, depth: number): number {
      node.level = depth;
      let maxDepth = depth;
      for (const child of node.children) {
        const childMax = assignLevels(child, depth + 1);
        if (childMax > maxDepth) maxDepth = childMax;
      }
      return maxDepth;
    }

    function countTotalDescendants(node: NetworkTreeNode): number {
      let count = node.children.length;
      for (const child of node.children) {
        count += countTotalDescendants(child);
      }
      return count;
    }

    const maxLevel = assignLevels(rootNode, 0);
    const totalDownlineCount = countTotalDescendants(rootNode);

    return NextResponse.json({
      tree: rootNode,
      totalDownlineCount,
      levelsCount: maxLevel,
      isSuperadmin,
      sponsorsList,
      selectedRoot,
    });
  } catch (error: unknown) {
    console.error("GET /api/admin/users/tree error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
