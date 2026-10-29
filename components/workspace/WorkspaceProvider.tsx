"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  WORKSPACE_HOME,
  availableWorkspaces,
  resolveActiveWorkspace,
  type Workspace,
} from "@/lib/workspaces";

/**
 * Tracks which workspace the user is currently in (M5.1b, plan §6.2).
 *
 * The active workspace is stored per tab, per user, in sessionStorage — so it
 * resets with a new session and needs no server state. It only ever selects
 * between workspaces the user is entitled to.
 *
 * sessionStorage is read through `useSyncExternalStore`, which is the React
 * primitive for external mutable sources: it gives a correct server snapshot
 * (null) for SSR and avoids the extra render pass that reading it in an effect
 * and calling setState would cause.
 *
 * This is presentation state. It grants nothing: every API keeps its own
 * server-side role checks.
 */

interface WorkspaceContextValue {
  /** Workspaces this user may enter, Admin first. */
  available: Workspace[];
  /** The workspace currently in view. */
  active: Workspace;
  /** Switch workspace and navigate to its home. */
  setActive: (workspace: Workspace) => void;
  /** True when the profile carries the superadmin role. */
  isSuperadmin: boolean;
  /** True when more than one workspace is available (so a switch is useful). */
  canSwitch: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined);

/** Fired after our own writes so `useSyncExternalStore` re-reads immediately. */
const WORKSPACE_CHANGE_EVENT = "swaraj:workspace-change";

function storageKey(uid: string) {
  return `swaraj-workspace:${uid}`;
}

function readStored(uid: string | undefined): string | null {
  if (!uid) return null;
  try {
    return sessionStorage.getItem(storageKey(uid));
  } catch {
    // Storage unavailable (private mode, blocked site data) — fall back to defaults.
    return null;
  }
}

function writeStored(uid: string | undefined, workspace: Workspace) {
  if (!uid) return;
  try {
    sessionStorage.setItem(storageKey(uid), workspace);
    window.dispatchEvent(new Event(WORKSPACE_CHANGE_EVENT));
  } catch {
    // Storage unavailable — the workspace still works for this render pass.
  }
}

function subscribe(onStoreChange: () => void) {
  try {
    window.addEventListener("storage", onStoreChange);
    window.addEventListener(WORKSPACE_CHANGE_EVENT, onStoreChange);
    return () => {
      window.removeEventListener("storage", onStoreChange);
      window.removeEventListener(WORKSPACE_CHANGE_EVENT, onStoreChange);
    };
  } catch {
    return () => {};
  }
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const roles = profile?.roles;
  const uid = profile?.uid;

  const available = useMemo(() => availableWorkspaces(roles), [roles]);

  const getSnapshot = useCallback(() => readStored(uid), [uid]);
  const getServerSnapshot = useCallback(() => null, []);
  const stored = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const active = useMemo(
    () => resolveActiveWorkspace(roles, pathname ?? "/", stored),
    [roles, pathname, stored]
  );

  // Keep storage in step when navigation itself changes the workspace, so a
  // refresh lands back in the same place.
  useEffect(() => {
    if (!uid) return;
    if (available.length < 2) return;
    if (readStored(uid) !== active) writeStored(uid, active);
  }, [uid, active, available.length]);

  const setActive = useCallback(
    (workspace: Workspace) => {
      if (!available.includes(workspace)) return;
      writeStored(uid, workspace);
      router.push(WORKSPACE_HOME[workspace]);
    },
    [available, uid, router]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      available,
      active,
      setActive,
      isSuperadmin: Array.isArray(roles) && roles.includes("superadmin"),
      canSwitch: available.length > 1,
    }),
    [available, active, setActive, roles]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (context === undefined) {
    throw new Error("useWorkspace must be used within a WorkspaceProvider");
  }
  return context;
}
