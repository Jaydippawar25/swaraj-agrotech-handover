/**
 * v0.5.2 — keyboard movement for `components/ui/Menu.tsx`. Pure: no React, no
 * DOM, so the tests call it directly.
 *
 * Items are described by their disabled flags only; an index is a position in
 * that list, and -1 means "no enabled item".
 */

/** The first enabled item, or -1 when every item is disabled (or there are none). */
export function firstEnabled(disabled: readonly boolean[]): number {
  return disabled.findIndex((d) => !d);
}

/** The last enabled item, or -1. */
export function lastEnabled(disabled: readonly boolean[]): number {
  for (let i = disabled.length - 1; i >= 0; i--) if (!disabled[i]) return i;
  return -1;
}

/**
 * The next enabled item from `from` in direction `step`, wrapping at either end
 * and skipping disabled items. With nothing focused (`from` -1), ArrowDown goes
 * to the first enabled item and ArrowUp to the last. -1 when none is enabled.
 */
export function nextEnabled(disabled: readonly boolean[], from: number, step: 1 | -1): number {
  const n = disabled.length;
  if (n === 0) return -1;
  if (from < 0 || from >= n) return step === 1 ? firstEnabled(disabled) : lastEnabled(disabled);
  for (let k = 1; k <= n; k++) {
    const i = (((from + step * k) % n) + n) % n;
    if (!disabled[i]) return i;
  }
  return -1;
}

/**
 * The item a key moves focus to: ArrowDown / ArrowUp (with wrap-around), Home
 * and End. `null` for any other key, so the caller leaves it alone (Enter and
 * Space activate the focused item natively, as a button does).
 */
export function indexForKey(key: string, disabled: readonly boolean[], current: number): number | null {
  switch (key) {
    case "ArrowDown":
      return nextEnabled(disabled, current, 1);
    case "ArrowUp":
      return nextEnabled(disabled, current, -1);
    case "Home":
      return firstEnabled(disabled);
    case "End":
      return lastEnabled(disabled);
    default:
      return null;
  }
}
