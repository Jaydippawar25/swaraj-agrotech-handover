import type { Transition, Variants } from "framer-motion";

/**
 * Shared Framer Motion variants (M5.1b, plan §5.4).
 *
 * Durations and easing mirror the design tokens in `styles/globals.css`
 * (--duration-fast/base/slow, --ease-out) so motion and CSS stay in step.
 * The app is wrapped in <MotionConfig reducedMotion="user">, so the OS
 * "reduce motion" setting removes movement without any extra branching here.
 *
 * Motion is subtle and purposeful only: no looping, decorative or parallax
 * animation.
 */

/** cubic-bezier(0.2, 0.6, 0.2, 1) — the token easing. */
export const EASE_OUT = [0.2, 0.6, 0.2, 1] as const;

export const DURATION = {
  fast: 0.15,
  base: 0.22,
  slow: 0.32,
} as const;

export const transitionFast: Transition = { duration: DURATION.fast, ease: EASE_OUT };
export const transitionBase: Transition = { duration: DURATION.base, ease: EASE_OUT };
export const transitionSlow: Transition = { duration: DURATION.slow, ease: EASE_OUT };

/** Page content on navigation: fade + 8px rise. */
export const pageVariants: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: transitionBase },
  exit: { opacity: 0, transition: transitionFast },
};

/** Content cross-fade, e.g. when switching workspace. */
export const fadeVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: transitionBase },
  exit: { opacity: 0, transition: transitionFast },
};

/**
 * Staggered list container (stat tiles, the attention list).
 * Capped at 6 children by `staggerChildren` * max index, per the plan.
 */
export const staggerContainer: Variants = {
  hidden: { opacity: 1 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04, delayChildren: 0.02 },
  },
};

export const staggerItem: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: transitionBase },
};

/** Mobile "More" sheet: slides up from the bottom. */
export const sheetVariants: Variants = {
  hidden: { y: "100%" },
  visible: { y: 0, transition: transitionSlow },
  exit: { y: "100%", transition: transitionBase },
};

/** Backdrop behind the sheet / modals. */
export const backdropVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: transitionBase },
  exit: { opacity: 0, transition: transitionFast },
};

/** Hover lift for cards that behave as links (desktop pointer only). */
export const cardHover = {
  whileHover: { y: -2 },
  transition: transitionFast,
} as const;

/** Shared layout id for the sidebar's active-item pill. */
export const SIDEBAR_ACTIVE_LAYOUT_ID = "sw-sidebar-active";

/** Shared layout id for the workspace switch thumb. */
export const WORKSPACE_THUMB_LAYOUT_ID = "sw-workspace-thumb";

/*
 * Charts (M6.1 B3, UX spec §4.9). `MotionConfig reducedMotion="user"` removes
 * transform animations but NOT `pathLength`, so `LineChart` checks
 * `useReducedMotion()` and skips `chartDraw` itself; under reduced motion only
 * the 150 ms `chartFade` opacity remains.
 */

/** Data swaps: opacity only, 150 ms. */
export const chartFade: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: transitionFast },
};

/** A line drawing in on first load: `pathLength` 0 → 1, 320 ms. */
export const chartDraw: Variants = {
  hidden: { pathLength: 0 },
  visible: { pathLength: 1, transition: transitionSlow },
};

/**
 * Bars growing from the baseline on first load, 220 ms, staggered by 0.02 s
 * and capped at 12 bars (`custom` is the bar index). Apply with
 * `style={{ transformBox: "fill-box", transformOrigin: "bottom" }}` (vertical)
 * or `"left"` (horizontal) and the matching `axis` in `custom`.
 */
export const chartGrow: Variants = {
  hidden: (c: { axis: "x" | "y" }) => (c.axis === "y" ? { scaleY: 0 } : { scaleX: 0 }),
  visible: (c: { axis: "x" | "y"; index: number }) => ({
    ...(c.axis === "y" ? { scaleY: 1 } : { scaleX: 1 }),
    transition: { ...transitionBase, delay: Math.min(c.index, 12) * 0.02 },
  }),
};
