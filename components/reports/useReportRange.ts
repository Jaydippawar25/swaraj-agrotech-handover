"use client";

import { useCallback, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { parseReportQuery, reportQueryString, type ReportQueryState } from "@/lib/reports/ui-logic";

/**
 * The report period lives in the URL (UX spec §2.1): `?preset=last30` or
 * `?from=…&to=…`, plus `?g=` when the user picked a granularity. A reload, a
 * shared link and the print view all show the same report. Parsing is the
 * pure `parseReportQuery`; this hook only wires it to the router.
 *
 * Uses `useSearchParams`, so the page wraps its body in `<Suspense>`.
 */
export function useReportRange() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  // "Today" is fixed when the page opens, so presets don't drift across midnight mid-session.
  const [now] = useState(() => Date.now());

  const state = useMemo(() => parseReportQuery((key) => params.get(key), now), [params, now]);

  const update = useCallback(
    (next: Pick<ReportQueryState, "selection" | "range" | "chosenGranularity">) => {
      router.replace(`${pathname}?${reportQueryString(next)}`, { scroll: false });
    },
    [pathname, router]
  );

  return { ...state, now, update };
}
