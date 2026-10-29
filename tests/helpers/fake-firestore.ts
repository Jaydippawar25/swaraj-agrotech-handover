/**
 * A small, typed, in-memory stand-in for `@/lib/firebase-admin`, for the M5.2
 * delivery tests. Not a test file itself (vitest only collects `*.test.ts`).
 *
 * What it models, because the tests assert on it:
 * - document refs and `where` queries (`==` and `<=`, the operators the routes use);
 * - transactions that record every read and write **in order** in `fake.log`,
 *   buffer their writes, and apply them only if the callback resolves — so a
 *   throw aborts the transaction's writes, as Firestore does;
 * - `fake.failReads`: a path whose transactional read throws, to inject a failure;
 * - `fake.beforeTxn`: runs as each transaction starts, to change data between a
 *   route's query and its transaction (a concurrent confirm, a demotion);
 * - `FieldValue` sentinels as plain markers, and `Timestamp.fromMillis`.
 *
 * `lib/wallet-server.ts` imports its own `FieldValue` from firebase-admin, so its
 * increments arrive here as real sentinel objects; the store keeps them as-is.
 */

export type Data = Record<string, unknown>;
export type FakeTimestamp = { toMillis: () => number; __ts: number };

export const ts = (ms: number): FakeTimestamp => ({ toMillis: () => ms, __ts: ms });

type Filter = [field: string, op: '==' | '<=', value: unknown];

const millis = (v: unknown): number | null => {
  if (typeof v === 'number') return v;
  const t = v as { toMillis?: () => number } | null | undefined;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : null;
};

export class FakeRef {
  readonly path: string;
  constructor(readonly col: string, readonly id: string) {
    this.path = `${col}/${id}`;
  }
  async get() {
    return snapshotOf(this);
  }
}

/**
 * Additive (M6.1 B6, approved): ordering and paging for the release-due
 * fallback, orderBy(field).startAfter(snapshot).limit(n). A query without them
 * behaves exactly as before. describe() still prints the filters only, so the
 * logged query strings are unchanged.
 */
type Paging = { orderBy?: string; limit?: number; after?: { id: string } };

export class FakeQuery {
  constructor(readonly col: string, readonly filters: Filter[] = [], readonly paging: Paging = {}) {}
  where(field: string, op: '==' | '<=', value: unknown) {
    return new FakeQuery(this.col, [...this.filters, [field, op, value]], this.paging);
  }
  orderBy(field: string) {
    return new FakeQuery(this.col, this.filters, { ...this.paging, orderBy: field });
  }
  limit(n: number) {
    return new FakeQuery(this.col, this.filters, { ...this.paging, limit: n });
  }
  startAfter(snapshot: { id: string }) {
    return new FakeQuery(this.col, this.filters, { ...this.paging, after: snapshot });
  }
  describe() {
    return `${this.col}?${this.filters.map(([f, op, v]) => `${f}${op}${millis(v) ?? String(v)}`).join('&')}`;
  }
  async get() {
    fake.log.push(`query:${this.describe()}`);
    return runQuery(this);
  }
}

function snapshotOf(ref: FakeRef) {
  const data = fake.docs.get(ref.path);
  return { exists: data !== undefined, id: ref.id, ref, data: () => (data ? { ...data } : undefined) };
}

function matches(data: Data, [field, op, value]: Filter): boolean {
  const actual = data[field];
  if (op === '==') return actual === value;
  const a = millis(actual);
  const b = millis(value);
  return a !== null && b !== null && a <= b;
}

function runQuery(q: FakeQuery) {
  let docs = [...fake.docs.entries()]
    .filter(([path, data]) => path.startsWith(`${q.col}/`) && q.filters.every((f) => matches(data, f)))
    .map(([path]) => snapshotOf(new FakeRef(q.col, path.slice(q.col.length + 1))));
  // Additive (M6.1 B6): orderBy → by that field (as millis), then by id; startAfter; limit.
  const { orderBy, after, limit } = q.paging;
  if (orderBy) {
    const key = (d: (typeof docs)[number]) => millis(d.data()?.[orderBy]) ?? Number.NEGATIVE_INFINITY;
    docs = [...docs].sort((a, b) => key(a) - key(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  if (after) {
    const at = docs.findIndex((d) => d.id === after.id);
    docs = at >= 0 ? docs.slice(at + 1) : docs;
  }
  if (limit !== undefined) docs = docs.slice(0, limit);
  return { docs, empty: docs.length === 0, size: docs.length };
}

type Write = { op: 'set' | 'update'; path: string; data: Data; merge?: boolean };

export class FakeTxn {
  readonly writes: Write[] = [];
  get(target: FakeRef): Promise<ReturnType<typeof snapshotOf>>;
  get(target: FakeQuery): Promise<ReturnType<typeof runQuery>>;
  async get(target: FakeRef | FakeQuery) {
    if (target instanceof FakeQuery) {
      fake.log.push(`txn-query:${target.describe()}`);
      return runQuery(target);
    }
    fake.log.push(`txn-get:${target.path}`);
    if (fake.failReads.has(target.path)) throw new Error(`injected failure reading ${target.path}`);
    return snapshotOf(target);
  }
  set(ref: FakeRef, data: Data, opts?: { merge?: boolean }) {
    fake.log.push(`set:${ref.path}`);
    this.writes.push({ op: 'set', path: ref.path, data, merge: opts?.merge });
  }
  update(ref: FakeRef, data: Data) {
    fake.log.push(`update:${ref.path}`);
    this.writes.push({ op: 'update', path: ref.path, data });
  }
}

export const fake = {
  docs: new Map<string, Data>(),
  log: [] as string[],
  /** Every committed write, in commit order. */
  committed: [] as Write[],
  failReads: new Set<string>(),
  transactions: 0,
  tokens: {} as Record<string, string>,
  beforeTxn: null as null | ((n: number) => void),

  reset() {
    this.docs.clear();
    this.log.length = 0;
    this.committed.length = 0;
    this.failReads.clear();
    this.transactions = 0;
    this.tokens = {};
    this.beforeTxn = null;
  },

  seed(path: string, data: Data) {
    this.docs.set(path, data);
  },

  /** Only the transactional reads and the writes, in order. */
  txnLog() {
    return this.log.filter((l) => !l.startsWith('query:'));
  },
};

/** Additive (M6.3 D2): `doc()` with no id gets a generated one, as Firestore's does. */
let autoIds = 0;
const autoId = () => `auto_${String(++autoIds).padStart(4, '0')}`;

export const db = {
  collection: (col: string) => ({
    doc: (id?: string) => new FakeRef(col, id ?? autoId()),
    where: (field: string, op: '==' | '<=', value: unknown) => new FakeQuery(col).where(field, op, value),
    get: async () => runQuery(new FakeQuery(col)),
  }),
  runTransaction: async <T>(cb: (t: FakeTxn) => Promise<T>): Promise<T> => {
    fake.transactions += 1;
    fake.beforeTxn?.(fake.transactions);
    const t = new FakeTxn();
    const result = await cb(t);
    for (const w of t.writes) {
      const current = fake.docs.get(w.path);
      fake.docs.set(w.path, w.op === 'update' || w.merge ? { ...(current ?? {}), ...w.data } : { ...w.data });
      fake.committed.push(w);
    }
    return result;
  },
};

export const auth = {
  verifyIdToken: async (token: string) => {
    const uid = fake.tokens[token];
    if (!uid) throw new Error('Invalid token');
    return { uid };
  },
};

export const FieldValue = {
  serverTimestamp: () => 'TIMESTAMP',
  increment: (n: number) => ({ __increment: n }),
  delete: () => '__DELETE__',
};

export const Timestamp = {
  fromMillis: (ms: number) => ts(ms),
  fromDate: (d: Date) => ts(d.getTime()),
};
