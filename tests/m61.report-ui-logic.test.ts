import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_PRESET,
  activeSectionIndex,
  customRangeError,
  hasEarlierData,
  granularityOptions,
  kpiChange,
  kpiValueClass,
  parseReportQuery,
  partialNote,
  rangeContextLine,
  reportQueryString,
  resolveGranularity,
  sectionQuery,
  seriesSummary,
  showSectionChips,
} from '../lib/reports/ui-logic';
import { makeRange } from '../lib/reports/range';
import { ADMIN_NAV, CLIENT_NAV, mobileTabsFor, navFor } from '../lib/workspaces';
import * as motion from '../lib/motion';

/**
 * M6.1 B3 — the reports UI's rules, as pure functions (UX spec §2, §3, §5;
 * approval changes 3 and 4), plus source guards for the new UI directories.
 * Node only, no DOM.
 */

const NOW = Date.parse('2026-09-30T18:00:00Z'); // 23:30 IST, 30 Sep 2026
const parse = (query: string, now = NOW) => {
  const params = new URLSearchParams(query);
  return parseReportQuery((k) => params.get(k), now);
};

describe('URL ↔ range', () => {
  it('no query → the default range (Last 30 days), not a fall-back', () => {
    const s = parse('');
    expect(s.selection).toEqual({ kind: 'preset', preset: DEFAULT_PRESET });
    expect([s.range.from, s.range.to]).toEqual(['2026-09-01', '2026-09-30']);
    expect(s.granularity).toBe('day');
    expect(s.chosenGranularity).toBeNull();
    expect(s.fellBack).toBe(false);
  });

  it('a preset, in IST', () => {
    const s = parse('preset=last7');
    expect(s.selection).toEqual({ kind: 'preset', preset: 'last7' });
    expect([s.range.from, s.range.to]).toEqual(['2026-09-24', '2026-09-30']);
    // 00:15 IST on 1 Oct, while UTC still says 30 Sep: "today" is 1 Oct.
    expect(parse('preset=today', Date.parse('2026-09-30T18:45:00Z')).range.from).toBe('2026-10-01');
  });

  it('a custom range with a chosen granularity', () => {
    const s = parse('from=2026-08-01&to=2026-09-30&g=week');
    expect(s.selection).toEqual({ kind: 'custom' });
    expect([s.range.from, s.range.to, s.range.days]).toEqual(['2026-08-01', '2026-09-30', 61]);
    expect(s.granularity).toBe('week');
    expect(s.chosenGranularity).toBe('week');
  });

  it.each([
    'from=2026-02-30&to=2026-03-01',
    'from=2026-09-01&to=2099-01-01',
    'from=2026-09-30&to=2026-09-01',
    'from=2024-01-01&to=2026-09-30',
    'from=2026-09-01',
    'preset=everything',
  ])('invalid input %s falls back to the default range, flagged', (query) => {
    const s = parse(query);
    expect(s.selection).toEqual({ kind: 'preset', preset: DEFAULT_PRESET });
    expect([s.range.from, s.range.to]).toEqual(['2026-09-01', '2026-09-30']);
    expect(s.fellBack).toBe(true);
  });

  it('an invalid g is ignored (the default applies)', () => {
    const s = parse('preset=last30&g=year');
    expect(s.chosenGranularity).toBeNull();
    expect(s.granularity).toBe('day');
  });

  it.each(['preset=last90', 'preset=thisFy&g=month', 'from=2026-08-01&to=2026-09-30&g=week', 'from=2026-09-10&to=2026-09-10'])(
    'round-trips %s',
    (query) => {
      const s = parse(query);
      const again = parse(reportQueryString(s));
      expect(again).toEqual(s);
      expect(reportQueryString(again)).toBe(reportQueryString(s));
    }
  );

  it('writes a preset by name, a custom range by its dates, and g only when chosen', () => {
    expect(reportQueryString(parse('preset=last7'))).toBe('preset=last7');
    expect(reportQueryString(parse('from=2026-09-01&to=2026-09-15&g=day'))).toBe('from=2026-09-01&to=2026-09-15&g=day');
  });

  it('the API query for one section', () => {
    expect(sectionQuery('sales', makeRange('2026-09-01', '2026-09-30'), 'week')).toBe(
      'section=sales&from=2026-09-01&to=2026-09-30&g=week'
    );
  });
});

describe('the granularity rule', () => {
  it('Day is offered up to 120 days, then disabled; Week and Month always', () => {
    expect(granularityOptions(120).map((o) => o.disabled)).toEqual([false, false, false]);
    expect(granularityOptions(121).map((o) => [o.value, o.disabled])).toEqual([
      ['day', true],
      ['week', false],
      ['month', false],
    ]);
  });

  it('a chosen option is used when allowed, otherwise the default for the range', () => {
    expect(resolveGranularity('month', 30)).toBe('month');
    expect(resolveGranularity('day', 200)).toBe('month'); // Day disabled → default for 200 days
    expect(resolveGranularity('day', 100)).toBe('day');
    expect(resolveGranularity(null, 100)).toBe('week');
  });

  it('a URL asking for Day over a long range keeps the choice but shows the default', () => {
    const s = parse('from=2026-01-01&to=2026-09-30&g=day');
    expect(s.chosenGranularity).toBe('day');
    expect(s.granularity).toBe('month');
  });
});

describe('the KPI change wording (UX §3; B5b fix in B6)', () => {
  const prev = '2 – 31 Aug 2026';
  // The data starts well before the previous period, unless a test says otherwise.
  const base = { previousLabel: prev, previousTo: '2026-08-31', dataStartDate: '2026-01-15' };

  it('a rise', () => {
    expect(kpiChange({ ...base, current: 150, previous: 100, ratio: 0.5 })).toEqual({
      arrow: '▲',
      text: '50.0% vs 2 – 31 Aug 2026',
      srText: 'Up 50.0% compared with 2 – 31 Aug 2026.',
      tone: 'positive',
    });
  });

  it('a fall', () => {
    expect(kpiChange({ ...base, current: 97, previous: 100, ratio: -0.03 })).toMatchObject({
      arrow: '▼',
      text: '3.0% vs 2 – 31 Aug 2026',
      tone: 'negative',
    });
  });

  it('no change', () => {
    expect(kpiChange({ ...base, current: 100, previous: 100, ratio: 0 })).toMatchObject({
      arrow: '—',
      text: 'no change vs 2 – 31 Aug 2026',
      tone: 'neutral',
    });
  });

  // B6 (B5b fix): changed from B5's "none in <dates>" — the words now say
  // which way, from or to zero. Changed assertions: this test and the next.
  it('0 → more than 0 reads "▲ up from ₹0 in <dates>" ("up from 0" for counts) — never "+∞%"', () => {
    expect(kpiChange({ ...base, current: 100, previous: 0, ratio: null })).toEqual({
      arrow: '▲',
      text: 'up from ₹0 in 2 – 31 Aug 2026',
      srText: 'Up from ₹0 in 2 – 31 Aug 2026.',
      tone: 'positive',
    });
    expect(kpiChange({ ...base, current: 7, previous: 0, ratio: null, unit: 'count' }).text).toBe('up from 0 in 2 – 31 Aug 2026');
    // Refunds up from zero is bad.
    expect(kpiChange({ ...base, current: 100, previous: 0, ratio: null, invert: true, noun: 'refunds' }).tone).toBe('negative');
  });

  it('more than 0 → 0 reads "▼ down to ₹0 vs <dates>" ("down to 0" for counts)', () => {
    expect(kpiChange({ ...base, current: 0, previous: 500, ratio: -1 })).toEqual({
      arrow: '▼',
      text: 'down to ₹0 vs 2 – 31 Aug 2026',
      srText: 'Down to ₹0 compared with 2 – 31 Aug 2026.',
      tone: 'negative',
    });
    expect(kpiChange({ ...base, current: 0, previous: 3, ratio: -1, unit: 'count' }).text).toBe('down to 0 vs 2 – 31 Aug 2026');
    expect(kpiChange({ ...base, current: 0, previous: 500, ratio: -1, invert: true, noun: 'refunds' }).tone).toBe('positive');
  });

  it('0 against 0 is no change', () => {
    expect(kpiChange({ ...base, current: 0, previous: 0, ratio: null })).toMatchObject({
      arrow: '—',
      text: 'no change vs 2 – 31 Aug 2026',
      tone: 'neutral',
    });
  });

  it('the previous period ends before the data starts → "no earlier data", no arrow (B5b fix)', () => {
    const noEarlier = { arrow: '', text: 'no earlier data', srText: 'No earlier data to compare with 2 – 31 Aug 2026.', tone: 'neutral' };
    // Data starts after the previous period's last day.
    expect(kpiChange({ ...base, dataStartDate: '2026-09-03', current: 100, previous: 0, ratio: null })).toEqual(noEarlier);
    // No data at all.
    expect(kpiChange({ ...base, dataStartDate: null, current: 0, previous: 0, ratio: null })).toEqual(noEarlier);
    // It wins over every other case, a rise included.
    expect(kpiChange({ ...base, dataStartDate: '2026-09-01', current: 150, previous: 100, ratio: 0.5 }).text).toBe('no earlier data');
  });

  it('data starting on the previous period\'s last day is enough to compare', () => {
    expect(kpiChange({ ...base, dataStartDate: '2026-08-31', current: 100, previous: 0, ratio: null }).text).toBe('up from ₹0 in 2 – 31 Aug 2026');
    expect(hasEarlierData('2026-08-31', '2026-08-31')).toBe(true);
    expect(hasEarlierData('2026-09-01', '2026-08-31')).toBe(false);
    expect(hasEarlierData(null, '2026-08-31')).toBe(false);
  });

  it('no basis to compare (e.g. AOV with no paid orders before) reads "no orders in <dates>"', () => {
    expect(kpiChange({ ...base, current: 100, previous: null, ratio: null })).toEqual({
      arrow: '',
      text: 'no orders in 2 – 31 Aug 2026',
      srText: 'No orders in 2 – 31 Aug 2026 to compare with.',
      tone: 'neutral',
    });
    expect(kpiChange({ ...base, current: null, previous: 100, ratio: null })).toMatchObject({
      arrow: '',
      text: 'no orders in this period',
      tone: 'neutral',
    });
  });

  it('"no previous data" and "none in" are never used, and nothing reads ∞ or NaN', () => {
    for (const input of [
      { current: 100, previous: 0, ratio: null },
      { current: 0, previous: 100, ratio: -1 },
      { current: 0, previous: 0, ratio: null },
      { current: null, previous: 100, ratio: null },
      { current: 100, previous: null, ratio: null },
      { current: null, previous: null, ratio: null },
    ]) {
      for (const dataStartDate of ['2026-01-15', null]) {
        const c = kpiChange({ ...base, dataStartDate, ...input });
        expect(c.text).not.toMatch(/no previous data|none in|∞|NaN|Infinity/);
        expect(c.srText).not.toMatch(/no previous data|none in|∞|NaN|Infinity/i);
      }
    }
  });

  it('refunds are inverted: a rise is bad and the words say "more refunds"', () => {
    expect(kpiChange({ ...base, current: 300, previous: 200, ratio: 0.5, invert: true, noun: 'refunds' })).toEqual({
      arrow: '▲',
      text: '50.0% more refunds vs 2 – 31 Aug 2026',
      srText: 'Up 50.0% more refunds compared with 2 – 31 Aug 2026.',
      tone: 'negative',
    });
    expect(kpiChange({ ...base, current: 100, previous: 200, ratio: -0.5, invert: true, noun: 'refunds' })).toMatchObject({
      arrow: '▼',
      text: '50.0% fewer refunds vs 2 – 31 Aug 2026',
      tone: 'positive',
    });
  });

  it('large changes use Indian grouping', () => {
    expect(kpiChange({ ...base, current: 52_000, previous: 1, ratio: 51_999 }).text).toBe('51,99,900.0% vs 2 – 31 Aug 2026');
  });
});

describe('"On this page" follows scrolling (B5, B4 polish a)', () => {
  // Section tops relative to the viewport; the line is 200px down.
  it('at the top of the page the first section is current', () => {
    expect(activeSectionIndex([400, 900, 1400], 200)).toBe(0);
  });

  it('scrolling down: the last section whose top has passed the line', () => {
    expect(activeSectionIndex([-300, 150, 700], 200)).toBe(1);
    expect(activeSectionIndex([-1300, -800, -100], 200)).toBe(2);
  });

  it('scrolling back up: the earlier section becomes current again', () => {
    expect(activeSectionIndex([-50, 260, 800], 200)).toBe(0);
  });

  it('a section whose top is exactly on the line counts as reached', () => {
    expect(activeSectionIndex([-500, 200, 900], 200)).toBe(1);
  });
});

describe('layout rules', () => {
  it('"On this page" shows above 4 sections: the admin page (5) and the superadmin page (8)', () => {
    expect(showSectionChips(4)).toBe(false);
    expect(showSectionChips(5)).toBe(true);
    expect(showSectionChips(6)).toBe(true);
    expect(showSectionChips(8)).toBe(true);
  });

  it('KPI values step down by length at narrow widths and are never cut off (approval change 4)', () => {
    const short = kpiValueClass('₹950.00');
    const mid = kpiValueClass('₹4,12,300.00');
    const long = kpiValueClass('₹1,23,45,678.90');
    expect(short).toContain('text-2xl');
    expect(mid).toContain('text-xl');
    expect(long).toContain('text-lg');
    for (const c of [short, mid, long]) {
      expect(c).toMatch(/@min-\[\d+rem\]:text-money/);
      expect(c).toContain('[overflow-wrap:anywhere]');
      expect(c).not.toMatch(/truncate|overflow-hidden|text-ellipsis|\bhidden\b/);
    }
  });

  it('the context line names the period, the bucket, the comparison and the time zone', () => {
    expect(rangeContextLine(makeRange('2026-09-01', '2026-09-30'), 'day')).toBe(
      '1 – 30 Sep 2026 · daily · compared with 2 – 31 Aug 2026 · India Standard Time'
    );
  });

  it('custom range errors read plainly; a valid range has none', () => {
    expect(customRangeError('', '2026-09-30', NOW)).toBe('Choose both dates.');
    expect(customRangeError('2026-09-01', '2026-09-30', NOW)).toBeNull();
    expect(customRangeError('2026-09-01', '2026-10-05', NOW)).toBe('The end date is in the future.');
  });
});

describe('chart text', () => {
  it('a partial week or month says how much of it is in the range', () => {
    expect(partialNote({ from: '2026-09-30', to: '2026-10-04', partial: true }, 'week')).toBe('partial, 5 of 7 days');
    expect(partialNote({ from: '2026-02-01', to: '2026-02-10', partial: true }, 'month')).toBe('partial, 10 of 28 days');
    expect(partialNote({ from: '2028-02-01', to: '2028-02-10', partial: true }, 'month')).toBe('partial, 10 of 29 days');
    expect(partialNote({ from: '2026-09-28', to: '2026-10-04', partial: false }, 'week')).toBeUndefined();
    expect(partialNote({ from: '2026-09-28', to: '2026-09-28', partial: true }, 'day')).toBeUndefined();
  });

  it('the chart summary gives the total and the peak, or says the period is empty', () => {
    const fmt = (v: number) => `₹${v}`;
    expect(
      seriesSummary({ title: 'Net sales by day', span: '1 – 3 Sep 2026', points: [
        { rangeLabel: '1 Sep 2026', value: 5 }, { rangeLabel: '2 Sep 2026', value: 9 }, { rangeLabel: '3 Sep 2026', value: 1 },
      ], format: fmt })
    ).toBe('Net sales by day, 1 – 3 Sep 2026: ₹15 in total; highest on 2 Sep 2026 (₹9).');
    expect(seriesSummary({ title: 'Orders by day', span: 'x', points: [{ rangeLabel: 'a', value: 0 }], format: fmt })).toBe(
      'Orders by day, x: nothing in this period.'
    );
    expect(
      seriesSummary({ title: 'Top products', span: 'x', points: [{ rangeLabel: 'Seed drill', value: 3 }], format: fmt, total: false, topPhrase: 'led by' })
    ).toBe('Top products, x: led by Seed drill (₹3).');
  });
});

describe('navigation (additive)', () => {
  it('admin "Reports" sits right after Overview, ungrouped, and is not a mobile tab', () => {
    const hrefs = ADMIN_NAV.map((i) => i.href);
    expect(hrefs.indexOf('/admin/reports')).toBe(hrefs.indexOf('/admin') + 1);
    const item = ADMIN_NAV.find((i) => i.href === '/admin/reports');
    expect(item).toMatchObject({ label: 'Reports', group: '', exact: true });
    expect(item?.mobileTab).toBeFalsy();
    expect(item?.roles).toBeUndefined(); // admin and superadmin
    expect(mobileTabsFor('admin', ['superadmin']).map((i) => i.href)).not.toContain('/admin/reports');
  });

  it('client "Reports" (B5) sits in the existing Earnings group, after Rewards, and is not a mobile tab', () => {
    const item = CLIENT_NAV.find((i) => i.href === '/store/reports');
    expect(item).toMatchObject({ label: 'Reports', group: 'Earnings', exact: true });
    expect(item?.mobileTab).toBeFalsy();
    const earnings = CLIENT_NAV.filter((i) => i.group === 'Earnings').map((i) => i.href);
    // B6c adds "Invite members" after Reports (plan R8).
    // M6.3 D4 (pre-approved, plan §6.2 Rev 4): the menu swap, Rewards → Rank.
    expect(earnings).toEqual(['/wallet', '/store/commissions', '/store/rank', '/store/reports', '/store/invites']);
    // No new group: the client groups stay exactly as m51b.workspaces pins them.
    expect(navFor('client', ['client']).map((g) => g.group)).toEqual(['', 'Shop', 'Sell', 'Earnings', 'Account']);
    expect(mobileTabsFor('client', ['client']).map((i) => i.href)).not.toContain('/store/reports');
  });
});

describe('source guards for the new UI (UX §3, §6)', () => {
  const ROOT = path.resolve(__dirname, '..');
  const DIRS = ['components/charts', 'components/reports', 'app/(workspace)/admin/reports', 'app/(workspace)/store/reports'];
  const files = DIRS.flatMap((dir) =>
    fs.readdirSync(path.join(ROOT, dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}/${f}`)
  );
  const read = (f: string) =>
    fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');

  it('finds the new files', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
  });

  it.each(['no -[Npx] class', 'no raw hex', 'no rgba()', 'no text-white', 'no dangerouslySetInnerHTML'])('%s', (rule) => {
    const pattern: Record<string, RegExp> = {
      'no -[Npx] class': /[\w:.-]*-\[-?[\d.]+px\]/,
      'no raw hex': /#[0-9A-Fa-f]{3,8}\b/,
      'no rgba()': /rgba?\(/,
      'no text-white': /\b(?:text|bg|border)-white\b/,
      'no dangerouslySetInnerHTML': /dangerouslySetInnerHTML|innerHTML/,
    };
    expect(files.filter((f) => pattern[rule].test(read(f)))).toEqual([]);
  });

  it('every chart SVG is aria-hidden; the frame is one named, described, focusable group', () => {
    for (const f of ['components/charts/LineChart.tsx', 'components/charts/BarChart.tsx']) {
      const src = read(f);
      const svgs = src.match(/<svg[\s\S]*?>/g) ?? [];
      expect(svgs.length).toBeGreaterThan(0);
      for (const svg of svgs) expect(svg).toContain('aria-hidden="true"');
    }
    const frame = read('components/charts/ChartFrame.tsx');
    for (const needle of ['role="group"', 'aria-roledescription="chart"', 'aria-labelledby={titleId}', 'aria-describedby={summaryId}', 'tabIndex={0}', 'aria-live="polite"', '"Home"', '"End"', '"Escape"']) {
      expect(frame).toContain(needle);
    }
  });

  it('View as table uses aria-pressed; tables have a caption and row headers', () => {
    expect(read('components/reports/ReportSection.tsx')).toContain('aria-pressed={asTable}');
    const table = read('components/reports/ReportTable.tsx');
    expect(table).toContain('<caption');
    expect(table).toContain('scope="row"');
  });

  it('the client page fetches one section per request; a hidden level says why to screen readers', () => {
    const page = read('app/(workspace)/store/reports/page.tsx');
    expect(page).toContain('<Suspense');
    expect(page.match(/useReportSection</g)?.length).toBe(7);
    expect(page).toContain('Hidden: fewer than 3 members');
    expect(page).toMatch(/className="sr-only">[^<]*{HIDDEN_REASON}/);
    expect(page).toContain('excl. hidden levels');
    expect(page).toContain('pending');
  });

  it('the page wraps useSearchParams in Suspense and fetches one section per request', () => {
    const page = read('app/(workspace)/admin/reports/page.tsx');
    expect(page).toContain('<Suspense');
    expect(page.match(/useReportSection</g)?.length).toBe(9);
  });
});

describe('tokens, print and motion (UX §3, §4.9, §7)', () => {
  const CSS = fs.readFileSync(path.resolve(__dirname, '..', 'styles', 'globals.css'), 'utf8');
  const light = CSS.slice(CSS.indexOf(':root, .theme-light {'), CSS.indexOf('.dark, .theme-dark {'));
  const dark = CSS.slice(CSS.indexOf('.dark, .theme-dark {'), CSS.indexOf('@theme inline'));
  const TOKENS = ['--chart-1', '--chart-compare', '--chart-grid', '--chart-axis', '--chart-crosshair'];

  it('the five chart tokens are defined in both themes and exposed to Tailwind', () => {
    for (const t of TOKENS) {
      expect(light, `${t} light`).toContain(`${t}:`);
      expect(dark, `${t} dark`).toContain(`${t}:`);
      expect(CSS).toContain(`--color-${t.slice(2)}: var(${t});`);
    }
    expect(light).toContain('--chart-1: #0E8A5F;');
    expect(dark).toContain('--chart-1: #1CA97A;');
  });

  it('the print block is scoped to report pages, forces light tokens and hides the shell', () => {
    const print = CSS.slice(CSS.indexOf('@media print'));
    expect(print).toContain('[data-report-page]');
    expect(print).toContain('color-scheme: light;');
    expect(print).toContain(':is(nav, header, aside)');
    expect(print).toContain('break-inside: avoid;');
  });

  it('chart marks fall back to the system text colour in forced colours (UX §6)', () => {
    const forced = CSS.slice(CSS.indexOf('@media (forced-colors: active)'));
    expect(forced).toContain('[data-report-page] svg [stroke="var(--chart-1)"]');
    expect(forced).toContain('CanvasText');
  });

  it('the chart variants exist and stay within 150–400 ms', () => {
    expect(motion.chartFade).toBeDefined();
    expect(motion.chartDraw).toBeDefined();
    expect(motion.chartGrow).toBeDefined();
    for (const d of Object.values(motion.DURATION)) {
      expect(d).toBeGreaterThanOrEqual(0.15);
      expect(d).toBeLessThanOrEqual(0.4);
    }
  });
});
