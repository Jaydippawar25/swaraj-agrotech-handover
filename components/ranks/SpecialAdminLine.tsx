"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { SpecialAdminBadge } from "@/components/ranks/RankBits";

/**
 * M6.3 D6 — Settings → Profile: the Special admin badge and its line (UX §2.7;
 * M6.4 E4: the pool is yearly, UX §2.10),
 * for an admin + client who qualifies now. Computed live by `GET /api/me/rank`
 * (`specialAdmin`); nothing renders for anyone else, or if the check fails
 * (a missing badge is not a money figure, so no error is shown).
 */
export function SpecialAdminLine() {
  const { user, profile } = useAuth();
  const roles = profile?.roles ?? [];
  const candidate = roles.includes("admin") && roles.includes("client") && !roles.includes("superadmin");
  const [special, setSpecial] = useState(false);

  useEffect(() => {
    if (!user || !candidate) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/me/rank", { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json();
        if (!cancelled && res.ok) setSpecial(body.specialAdmin === true);
      } catch {
        // No badge.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, candidate]);

  if (!candidate || !special) return null;
  return (
    <div className="flex flex-col gap-1 mt-2">
      <SpecialAdminBadge />
      <span className="text-meta text-text-secondary">You share in the yearly Special admin pool.</span>
    </div>
  );
}
