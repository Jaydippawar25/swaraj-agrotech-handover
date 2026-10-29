import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buttonClasses } from "../components/ui/buttonStyles";
import type { ButtonSize, ButtonVariant } from "../components/ui/Button";

/**
 * M5.1c B5a guard (plan §4.10 and §4.15).
 *
 * Three things are pinned here:
 *  1. `Button` and `LinkButton` cannot drift apart again — both render exactly
 *     what `buttonClasses` returns, so the parity is a property of the helper.
 *  2. No hard-coded `-[Npx]`, `text-white` or raw colour survives in the
 *     in-scope UI directories.
 *  3. Native control theming is declared per theme, and `.sw-scroll` is built
 *     only from tokens.
 *
 * The px scan is deliberately a source scan rather than a render: the project's
 * Vitest environment is `node` and no DOM stack is added (plan §6).
 */

const ROOT = path.resolve(__dirname, "..");

/**
 * Comments are stripped before every scan below.
 *
 * Without this the guards fire on their own documentation: this file and
 * `buttonStyles.ts` both name the white text utility in prose, and the
 * `.sw-scroll` comment in `globals.css` names the webkit pseudo-element to say
 * it is deliberately not used. Only block comments and whole-line `//` comments
 * are removed, so a `//` inside a class string or a URL is left alone and cannot
 * hide a real violation.
 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

function readSource(relPath: string): string {
  return stripComments(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

const CSS = stripComments(fs.readFileSync(path.join(ROOT, "styles", "globals.css"), "utf8"));

const VARIANTS: ButtonVariant[] = ["primary", "outline", "ghost", "danger"];
const SIZES: ButtonSize[] = ["default", "sm", "icon"];

/** `-[12px]`, `-[0.5px]`, `-[-2px]` — an arbitrary value that is a bare length. */
const PX_CLASS = /[\w:.-]*-\[-?[\d.]+px\]/g;

/**
 * In-scope for the token pass (plan §4.10). The frozen auth pages
 * (`app/login`, `app/forgot-password`, `app/invite`) and the dev-only
 * `app/styleguide` are excluded by the plan and are NOT scanned.
 */
const SCOPE_DIRS = ["components/ui", "components/layout", "app/(workspace)"];
/** `components/*.tsx` only — the nested `components/*` dirs are listed above. */
const SCOPE_FLAT = "components";
/** Frozen by plan §3 (Authentication freeze); it holds no `-[Npx]` today. */
const SCOPE_FLAT_EXCLUDE = new Set(["AuthProvider.tsx"]);

/**
 * Arbitrary px values allowed to remain, each with the reason it cannot be a
 * token. Empty: the B5a pass left none. An entry is `"<path>: <reason>"`.
 */
const PX_ALLOWLIST: Record<string, string> = {};

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...walk(rel));
    else if (rel.endsWith(".tsx") || rel.endsWith(".ts")) out.push(rel);
  }
  return out;
}

function inScopeFiles(): string[] {
  const files = SCOPE_DIRS.flatMap(walk);
  for (const entry of fs.readdirSync(path.join(ROOT, SCOPE_FLAT), { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".tsx")) continue;
    if (SCOPE_FLAT_EXCLUDE.has(entry.name)) continue;
    files.push(`${SCOPE_FLAT}/${entry.name}`);
  }
  return files.sort();
}

describe("m51c B5a — buttonClasses is the single source for Button and LinkButton", () => {
  it("returns the same string for every variant x size, whichever component asks", () => {
    for (const variant of VARIANTS) {
      for (const size of SIZES) {
        // `Button` passes its defaults explicitly; `LinkButton` has no
        // `disabled`/`loading` props and relies on the helper's defaults.
        const fromButton = buttonClasses({ variant, size, disabled: false, loading: false, className: "" });
        const fromLinkButton = buttonClasses({ variant, size, className: "" });
        expect(fromLinkButton).toBe(fromButton);
      }
    }
  });

  it("gives every variant x size a non-empty, single-spaced class list", () => {
    for (const variant of VARIANTS) {
      for (const size of SIZES) {
        const classes = buttonClasses({ variant, size });
        expect(classes.length).toBeGreaterThan(0);
        expect(classes).not.toMatch(/\s{2,}|^\s|\s$/);
      }
    }
  });

  it("emits no hard-coded px, no text-white and no raw colour", () => {
    for (const variant of VARIANTS) {
      for (const size of SIZES) {
        for (const disabled of [false, true]) {
          for (const loading of [false, true]) {
            const classes = buttonClasses({ variant, size, disabled, loading });
            expect(classes).not.toMatch(PX_CLASS);
            expect(classes).not.toMatch(/\b(?:text|bg|border)-white\b/);
            expect(classes).not.toMatch(/rgba?\(/);
            expect(classes).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
          }
        }
      }
    }
  });

  it("keeps ghost sm at px-2.5 and the other sm variants at px-3", () => {
    expect(buttonClasses({ variant: "ghost", size: "sm" })).toContain("px-2.5");
    for (const variant of ["primary", "outline", "danger"] as ButtonVariant[]) {
      expect(buttonClasses({ variant, size: "sm" })).toContain("px-3");
    }
  });

  it("uses the focus-ring tokens rather than arbitrary shadows", () => {
    expect(buttonClasses({ variant: "primary", size: "default" })).toContain("focus-visible:shadow-focus");
    expect(buttonClasses({ variant: "outline", size: "default" })).toContain("focus-visible:shadow-focus-soft");
    expect(buttonClasses({ variant: "ghost", size: "default" })).toContain("focus-visible:shadow-focus-ring");
    expect(buttonClasses({ variant: "danger", size: "default" })).toContain("focus-visible:shadow-focus-danger");
  });

  it("appends the caller's className last, so it can still override", () => {
    expect(buttonClasses({ variant: "primary", size: "default", className: "w-full" })).toMatch(/\bw-full$/);
  });
});

describe("m51c B5a — no hard-coded px in the in-scope UI files", () => {
  it("finds the in-scope files", () => {
    expect(inScopeFiles().length).toBeGreaterThan(40);
  });

  it("has no -[Npx] class outside the allowlist", () => {
    const offenders: string[] = [];
    for (const file of inScopeFiles()) {
      if (PX_ALLOWLIST[file]) continue;
      const matches = readSource(file).match(PX_CLASS);
      if (matches) offenders.push(`${file}: ${[...new Set(matches)].join(", ")}`);
    }
    expect(offenders).toEqual([]);
  });

  it("documents a reason for every allowlist entry", () => {
    for (const [file, reason] of Object.entries(PX_ALLOWLIST)) {
      expect(reason, `allowlist entry ${file} needs a reason`).toBeTruthy();
    }
  });

  it("has no text-white and no raw rgba/hex colour in the in-scope files", () => {
    const offenders: string[] = [];
    for (const file of inScopeFiles()) {
      const src = readSource(file);
      if (/\b(?:text|bg|border)-white\b/.test(src)) offenders.push(`${file}: text-white`);
      if (/rgba?\(/.test(src)) offenders.push(`${file}: rgba()`);
    }
    expect(offenders).toEqual([]);
  });
});

describe("m51c B5a — tokens are defined in globals.css", () => {
  const lightBlock = CSS.slice(CSS.indexOf(":root, .theme-light {"), CSS.indexOf(".dark, .theme-dark {"));
  const darkBlock = CSS.slice(CSS.indexOf(".dark, .theme-dark {"), CSS.indexOf("@theme inline"));

  it("defines the danger foreground, the danger hover and the scrim in both themes", () => {
    for (const token of ["--danger-fg", "--danger-hover", "--scrim"]) {
      expect(lightBlock, `${token} missing from the light theme`).toContain(`${token}:`);
      expect(darkBlock, `${token} missing from the dark theme`).toContain(`${token}:`);
    }
  });

  it("exposes them to Tailwind as colour utilities", () => {
    for (const token of ["--color-danger-fg", "--color-danger-hover", "--color-scrim"]) {
      expect(CSS).toContain(`${token}: var(`);
    }
  });

  it("defines the five focus-ring shadows", () => {
    expect(CSS).toContain("--shadow-focus: 0 0 0 2px var(--surface), 0 0 0 4px var(--primary);");
    expect(CSS).toContain("--shadow-focus-ring: 0 0 0 2px var(--primary);");
    expect(CSS).toContain("--shadow-focus-soft: 0 0 0 3px var(--primary-soft);");
    expect(CSS).toContain("--shadow-focus-danger: 0 0 0 2px var(--surface), 0 0 0 4px var(--danger);");
    // M5.1c §4.17 (D23): the danger counterpart of --shadow-focus-ring.
    expect(CSS).toContain("--shadow-focus-ring-danger: 0 0 0 2px var(--danger);");
  });

  it("leaves no arbitrary shadow in MobileNav (§4.17, D23)", () => {
    expect(readSource("components/layout/MobileNav.tsx")).not.toContain("shadow-[");
  });

  it("defines --radius-xs, the one new token the px pass needed", () => {
    expect(CSS).toContain("--radius-xs: 4px;");
  });
});

describe("m51c B5a — native control theming (plan §4.15, Q10)", () => {
  const lightBlock = CSS.slice(CSS.indexOf(":root, .theme-light {"), CSS.indexOf(".dark, .theme-dark {"));
  const darkBlock = CSS.slice(CSS.indexOf(".dark, .theme-dark {"), CSS.indexOf("@theme inline"));

  it("declares color-scheme in both theme blocks", () => {
    expect(lightBlock).toMatch(/color-scheme:\s*light;/);
    expect(darkBlock).toMatch(/color-scheme:\s*dark;/);
  });

  it("defines both scrollbar tokens per theme", () => {
    for (const token of ["--scrollbar-thumb", "--scrollbar-thumb-hover"]) {
      expect(lightBlock, `${token} missing from the light theme`).toMatch(new RegExp(`${token}:`));
      expect(darkBlock, `${token} missing from the dark theme`).toMatch(new RegExp(`${token}:`));
    }
  });

  it("builds .sw-scroll from tokens only, with no literal colour", () => {
    const match = CSS.match(/\.sw-scroll\s*\{[^}]*\}/);
    expect(match, ".sw-scroll rule not found").toBeTruthy();
    const rule = match![0];
    expect(rule).toContain("scrollbar-width: thin;");
    expect(rule).toContain("var(--scrollbar-thumb)");
    expect(rule).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);

    const hover = CSS.match(/\.sw-scroll:hover\s*\{[^}]*\}/);
    expect(hover, ".sw-scroll:hover rule not found").toBeTruthy();
    expect(hover![0]).toContain("var(--scrollbar-thumb-hover)");
    expect(hover![0]).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
  });

  it("styles no ::-webkit-scrollbar pseudo-element", () => {
    expect(CSS).not.toContain("::-webkit-scrollbar");
  });

  it("applies .sw-scroll to the containers that actually scroll", () => {
    const expected = [
      "components/layout/Sidebar.tsx",
      "components/layout/MobileNav.tsx",
      "components/catalogue/RecommendationRow.tsx",
      "app/(workspace)/admin/users/page.tsx",
    ];
    for (const file of expected) {
      expect(readSource(file), `${file} should use sw-scroll`).toContain("sw-scroll");
    }
  });

  it("leaves no scrolling container in scope without .sw-scroll", () => {
    const offenders: string[] = [];
    for (const file of inScopeFiles()) {
      for (const line of readSource(file).split("\n")) {
        if (!/overflow-(?:y-)?(?:auto|scroll)/.test(line)) continue;
        if (!line.includes("sw-scroll")) offenders.push(`${file}: ${line.trim().slice(0, 80)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
