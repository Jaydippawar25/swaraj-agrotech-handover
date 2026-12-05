import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  ADMIN_NAV,
  CLIENT_NAV,
  availableWorkspaces,
  defaultWorkspace,
  inviteRoleOptions,
  isNavItemActive,
  mobileTabsFor,
  navFor,
  navItemsFor,
  resolveActiveWorkspace,
  titleForPath,
  workspaceForPath,
} from '../lib/workspaces';

/**
 * WORKSPACE / UI TESTS (plan §8.1).
 *
 * These cover navigation and workspace *visibility* only. None of them is an API
 * authorization test: server-side role checks live in the API routes and in
 * `lib/server-guards.ts`, are unchanged by M5.1b, and are covered by the
 * `m51a.*` suites. Hiding a nav item is a UX convenience, never a security
 * boundary (plan Q1).
 */

const CLIENT = ['client'];
const ADMIN = ['admin'];
const SUPERADMIN = ['superadmin'];
const ADMIN_CLIENT = ['admin', 'client'];
const SUPER_CLIENT = ['superadmin', 'client'];
const JUNK = ['not_a_real_role'];

describe('availableWorkspaces', () => {
  it.each([
    ['client', CLIENT, ['client']],
    ['admin', ADMIN, []],
    ['superadmin', SUPERADMIN, ['admin']],
    ['admin+client', ADMIN_CLIENT, ['client']],
    ['superadmin+client', SUPER_CLIENT, ['admin', 'client']],
    ['junk role', JUNK, []],
    ['empty', [], []],
  ])('%s -> %j', (_label, roles, expected) => {
    expect(availableWorkspaces(roles)).toEqual(expected);
  });

  it('handles undefined and non-array roles without throwing', () => {
    expect(availableWorkspaces(undefined)).toEqual([]);
    // @ts-expect-error - deliberately wrong shape
    expect(availableWorkspaces('client')).toEqual([]);
  });
});

describe('defaultWorkspace — admin wins when both are available (superadmin only)', () => {
  it.each([
    ['client', CLIENT, 'client'],
    ['admin', ADMIN, 'client'],
    ['superadmin', SUPERADMIN, 'admin'],
    ['admin+client', ADMIN_CLIENT, 'client'],
    ['superadmin+client', SUPER_CLIENT, 'admin'],
  ])('%s -> %s', (_l, roles, expected) => {
    expect(defaultWorkspace(roles)).toBe(expected);
  });
});

describe('workspaceForPath', () => {
  it.each([
    // "/" is the landing route: the active workspace decides what it renders,
    // so it must not be owned by the client workspace (otherwise Admin+Client
    // could never be routed on to /admin).
    ['/', 'shared'],
    ['/products', 'client'],
    ['/products/abc', 'client'],
    ['/cart', 'client'],
    ['/checkout', 'client'],
    ['/checkout/abc', 'client'],
    ['/orders', 'client'],
    ['/orders/o1', 'client'],
    ['/store', 'client'],
    ['/store/orders', 'client'],
    ['/store/commissions', 'client'],
    ['/store/rank', 'client'], // M6.3 D5: the rewards page is removed
    ['/wallet', 'client'],
    ['/admin', 'admin'],
    ['/admin/orders', 'admin'],
    ['/admin/payouts', 'admin'],
    ['/admin/users', 'admin'],
    ['/admin/invites', 'admin'],
    ['/admin/products', 'admin'],
    ['/admin/commission', 'admin'],
    ['/admin/settings/ranks', 'admin'], // M6.3 D5: the reward settings page is removed
    ['/settings', 'shared'],
    ['/settings/anything', 'shared'],
  ])('%s -> %s', (pathname, expected) => {
    expect(workspaceForPath(pathname)).toBe(expected);
  });

  it('does not confuse a path that merely starts with the same letters', () => {
    // "/ordersomething" is not under "/orders"
    expect(workspaceForPath('/administrator')).toBe('client');
  });
});

describe('resolveActiveWorkspace', () => {
  it('the path wins over any stored preference', () => {
    expect(resolveActiveWorkspace(SUPER_CLIENT, '/admin/orders', 'client')).toBe('admin');
    expect(resolveActiveWorkspace(SUPER_CLIENT, '/wallet', 'admin')).toBe('client');
  });

  it('a shared path keeps the stored workspace', () => {
    expect(resolveActiveWorkspace(SUPER_CLIENT, '/settings', 'client')).toBe('client');
    expect(resolveActiveWorkspace(SUPER_CLIENT, '/settings', 'admin')).toBe('admin');
  });

  it('a shared path with no stored value uses the role default', () => {
    expect(resolveActiveWorkspace(SUPER_CLIENT, '/settings', null)).toBe('admin');
    expect(resolveActiveWorkspace(ADMIN_CLIENT, '/settings', null)).toBe('client');
    expect(resolveActiveWorkspace(CLIENT, '/settings', null)).toBe('client');
  });

  it('ignores a stored workspace the user is not entitled to', () => {
    // A plain superadmin has no client workspace, so a stored "client" is ignored.
    expect(resolveActiveWorkspace(SUPERADMIN, '/settings', 'client')).toBe('admin');
    // A plain client or special admin has no admin workspace.
    expect(resolveActiveWorkspace(CLIENT, '/settings', 'admin')).toBe('client');
    expect(resolveActiveWorkspace(ADMIN_CLIENT, '/settings', 'admin')).toBe('client');
  });

  it('ignores a junk stored value', () => {
    expect(resolveActiveWorkspace(SUPER_CLIENT, '/settings', 'nonsense')).toBe('admin');
    expect(resolveActiveWorkspace(SUPER_CLIENT, '/settings', '')).toBe('admin');
  });

  it('a plain superadmin on "/" still resolves to the admin workspace', () => {
    // "/" maps to the client workspace by path, but a superadmin-only user cannot enter it,
    // so the admin workspace is used (and `/` then redirects to `/admin`).
    expect(resolveActiveWorkspace(SUPERADMIN, '/', null)).toBe('admin');
  });

  it('special admin without superadmin always resolves to the client workspace', () => {
    expect(resolveActiveWorkspace(ADMIN_CLIENT, '/', null)).toBe('client');
    expect(resolveActiveWorkspace(ADMIN_CLIENT, '/admin', 'admin')).toBe('client');
    expect(resolveActiveWorkspace(ADMIN, '/', null)).toBe('client');
  });

  it('a user with no workspaces falls back to the default without throwing', () => {
    expect(resolveActiveWorkspace(JUNK, '/', null)).toBe('client');
  });

  // The landing route must not oscillate between "/" and "/admin".
  describe('"/" landing does not loop', () => {
    it('superadmin+client with no preference lands in admin, so "/" forwards to /admin once', () => {
      expect(resolveActiveWorkspace(SUPER_CLIENT, '/', null)).toBe('admin');
    });

    it('admin+client with no preference stays in client on "/"', () => {
      expect(resolveActiveWorkspace(ADMIN_CLIENT, '/', null)).toBe('client');
    });

    it('superadmin+client who switched to Client stays on "/" and renders the client home', () => {
      // If this returned "admin", "/" would redirect to /admin and the switch
      // could never reach the client workspace.
      expect(resolveActiveWorkspace(SUPER_CLIENT, '/', 'client')).toBe('client');
    });

    it('a plain client always renders the client home at "/"', () => {
      expect(resolveActiveWorkspace(CLIENT, '/', null)).toBe('client');
      expect(resolveActiveWorkspace(CLIENT, '/', 'admin')).toBe('client');
    });

    it('a plain superadmin always forwards "/" to the admin workspace', () => {
      expect(resolveActiveWorkspace(SUPERADMIN, '/', null)).toBe('admin');
      expect(resolveActiveWorkspace(SUPERADMIN, '/', 'client')).toBe('admin');
    });

    it('once on /admin the workspace stays admin for superadmin, so there is no bounce back', () => {
      expect(resolveActiveWorkspace(SUPER_CLIENT, '/admin', 'client')).toBe('admin');
    });
  });
});

describe('navFor', () => {
  it('hides the Configuration group from a plain admin', () => {
    const groups = navFor('admin', ADMIN).map((g) => g.group);
    expect(groups).not.toContain('Configuration');
  });

  it('shows the Configuration group to a superadmin', () => {
    const groups = navFor('admin', SUPERADMIN).map((g) => g.group);
    expect(groups).toContain('Configuration');
  });

  it('exposes the superadmin-only config routes to a superadmin only', () => {
    const adminHrefs = navItemsFor('admin', ADMIN).map((i) => i.href);
    const superHrefs = navItemsFor('admin', SUPERADMIN).map((i) => i.href);

    // M6.3 D4 (pre-approved, D3 review): the menu swap, Rewards → Ranks.
    for (const href of ['/admin/commission', '/admin/settings/ranks']) {
      expect(adminHrefs).not.toContain(href);
      expect(superHrefs).toContain(href);
    }
  });

  it('the client workspace never contains admin routes and vice versa', () => {
    const clientHrefs = navItemsFor('client', ADMIN_CLIENT).map((i) => i.href);
    const adminHrefs = navItemsFor('admin', ADMIN_CLIENT).map((i) => i.href);

    expect(clientHrefs.filter((h) => h.startsWith('/admin'))).toEqual([]);
    // /settings is shared and appears in both; everything else must not.
    expect(adminHrefs.filter((h) => h !== '/settings' && !h.startsWith('/admin'))).toEqual([]);
  });

  it('groups items in declaration order with the ungrouped item first', () => {
    const groups = navFor('client', CLIENT);
    expect(groups[0].group).toBe('');
    expect(groups.map((g) => g.group)).toEqual(['', 'Shop', 'Sell', 'Earnings', 'Account']);
  });

  it('no workspace exposes a Seller Tools group to a plain admin (the old mismatch)', () => {
    // A plain admin has no client workspace at all, so no selling items are reachable.
    expect(availableWorkspaces(ADMIN)).not.toContain('client');
  });
});

describe('desktop and mobile navigation come from the same config', () => {
  it.each([
    ['client', 'client' as const, CLIENT],
    ['admin', 'admin' as const, SUPERADMIN],
  ])('%s mobile tabs are a subset of the rail items', (_l, workspace, roles) => {
    const railHrefs = navItemsFor(workspace, roles).map((i) => i.href);
    const tabHrefs = mobileTabsFor(workspace, roles).map((i) => i.href);
    expect(tabHrefs.length).toBeGreaterThan(0);
    for (const href of tabHrefs) expect(railHrefs).toContain(href);
  });

  it('each workspace declares at most 4 bottom tabs, leaving room for More', () => {
    for (const roles of [CLIENT, ADMIN, SUPERADMIN, ADMIN_CLIENT]) {
      for (const ws of availableWorkspaces(roles)) {
        expect(mobileTabsFor(ws, roles).length).toBeLessThanOrEqual(4);
      }
    }
  });

  it('every rail item not in the tabs is still reachable (the More sheet renders the rest)', () => {
    const rail = navItemsFor('client', CLIENT);
    const tabs = mobileTabsFor('client', CLIENT);
    const rest = rail.filter((i) => !tabs.includes(i));
    // Cart and My orders specifically must be reachable on mobile (I-09).
    expect(rest.map((i) => i.href)).toEqual(expect.arrayContaining(['/cart', '/orders']));
  });
});

/**
 * Routes referenced by the navigation config but not yet built.
 * `/settings` was the only entry; it landed in B3, so this list is now empty
 * and every nav href is covered by the dead-link guard again.
 */
const PENDING_ROUTES: string[] = [];

describe('every nav href points at a real route', () => {
  /** Walks app/ and collects the URL path of every page.tsx. */
  const collectRoutes = (dir: string, prefix = ''): string[] => {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        // Route groups "(name)" are URL-invisible.
        const segment = entry.startsWith('(') && entry.endsWith(')') ? '' : `/${entry}`;
        out.push(...collectRoutes(full, `${prefix}${segment}`));
      } else if (entry === 'page.tsx') {
        out.push(prefix === '' ? '/' : prefix);
      }
    }
    return out;
  };

  const routes = collectRoutes(resolve(__dirname, '../app'));

  it('sanity: the route scan found the app routes', () => {
    expect(routes).toContain('/');
    expect(routes).toContain('/admin');
    expect(routes.length).toBeGreaterThan(15);
  });

  it.each([...CLIENT_NAV, ...ADMIN_NAV].map((i) => [i.href, i.label]))(
    '%s (%s) exists',
    (href) => {
      if (PENDING_ROUTES.includes(href as string)) {
        // Not built yet — tracked by PENDING_ROUTES and asserted below.
        return;
      }
      expect(routes).toContain(href);
    }
  );

  it.each(PENDING_ROUTES.length ? PENDING_ROUTES : ['(none)'])(
    'pending route %s is still genuinely missing — remove it from PENDING_ROUTES once built',
    (pending) => {
      if (pending === '(none)') {
        expect(PENDING_ROUTES).toEqual([]);
        return;
      }
      // Fails the moment the route lands, forcing PENDING_ROUTES to shrink.
      expect(
        routes.includes(pending),
        `${pending} now exists: delete it from PENDING_ROUTES so the dead-link guard covers it again`
      ).toBe(false);
    }
  );

  it('PENDING_ROUTES must be empty by B5 (close-out gate)', () => {
    // Intentionally lenient until B5: this documents the debt and lists it.
    // The B5 check in the plan asserts PENDING_ROUTES.length === 0.
    expect(Array.isArray(PENDING_ROUTES)).toBe(true);
    if (PENDING_ROUTES.length > 0) {
      console.warn(
        `[m51b] PENDING_ROUTES still has ${PENDING_ROUTES.length} entry/entries: ` +
          `${PENDING_ROUTES.join(', ')} — must be empty before the v0.3.3 checkpoint.`
      );
    }
  });
});

describe('the styleguide is not linked from any navigation (I-28)', () => {
  it('no nav item in any workspace links to /styleguide', () => {
    for (const item of [...CLIENT_NAV, ...ADMIN_NAV]) {
      expect(item.href).not.toBe('/styleguide');
      expect(item.href.startsWith('/styleguide')).toBe(false);
    }
  });

  it('no resolved navigation for any role includes it', () => {
    for (const roles of [CLIENT, ADMIN, SUPERADMIN, ADMIN_CLIENT, SUPER_CLIENT]) {
      for (const ws of availableWorkspaces(roles)) {
        const hrefs = navItemsFor(ws, roles).map((i) => i.href);
        expect(hrefs).not.toContain('/styleguide');
      }
    }
  });
});

describe('isNavItemActive', () => {
  const home = CLIENT_NAV.find((i) => i.href === '/dashboard')!;
  const products = CLIENT_NAV.find((i) => i.href === '/products')!;
  const store = CLIENT_NAV.find((i) => i.href === '/store')!;

  it('home matches only "/dashboard"', () => {
    expect(isNavItemActive(home, '/dashboard')).toBe(true);
    expect(isNavItemActive(home, '/products')).toBe(false);
  });

  it('a prefix item matches its children', () => {
    expect(isNavItemActive(products, '/products')).toBe(true);
    expect(isNavItemActive(products, '/products/abc')).toBe(true);
    expect(isNavItemActive(products, '/product')).toBe(false);
  });

  it('an exact item does not match its children', () => {
    expect(isNavItemActive(store, '/store')).toBe(true);
    expect(isNavItemActive(store, '/store/orders')).toBe(false);
  });
});

describe('titleForPath', () => {
  it.each([
    ['/dashboard', 'Home'],
    ['/wallet', 'Wallet'],
    ['/admin', 'Overview'],
    ['/admin/orders', 'Orders'],
    ['/admin/settings/ranks', 'Rank settings'], // M6.3 D4 (pre-approved): the menu swap
    ['/store/commissions', 'Commissions'],
    ['/settings', 'Settings'],
  ])('%s -> %s', (pathname, expected) => {
    expect(titleForPath(pathname)).toBe(expected);
  });

  it('uses the longest matching prefix for a detail route', () => {
    expect(titleForPath('/orders/order123')).toBe('My orders');
    expect(titleForPath('/products/abc')).toBe('Products');
  });

  it('falls back to the product name for an unknown path', () => {
    expect(titleForPath('/nope')).toBe('Swaraj Agrotech');
  });
});

describe('inviteRoleOptions — UI options only; the API stays authoritative (§7.8)', () => {
  it.each([
    ['admin', ADMIN, ['client']],
    ['admin+client', ADMIN_CLIENT, ['client']],
    ['superadmin', SUPERADMIN, ['client', 'admin']],
    ['superadmin+client', SUPER_CLIENT, ['client', 'admin']],
    ['client', CLIENT, []],
    ['junk', JUNK, []],
    ['empty', [], []],
  ])('%s -> %j', (_l, roles, expected) => {
    expect(inviteRoleOptions(roles)).toEqual(expected);
  });

  it('never offers superadmin to anyone (SI-2)', () => {
    for (const roles of [CLIENT, ADMIN, SUPERADMIN, ADMIN_CLIENT, SUPER_CLIENT]) {
      expect(inviteRoleOptions(roles)).not.toContain('superadmin');
    }
  });

  it('handles undefined roles', () => {
    expect(inviteRoleOptions(undefined)).toEqual([]);
  });
});
