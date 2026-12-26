// When a GraphQL query may leave. octokit would queue queries with the writes,
// one a second; here a key's queries leave at once, but never more in a minute
// than that queue lets through, and never ahead of a write issued before them.

const QUERY_WINDOW_MS = 60_000;

/** The most queries octokit's write queue starts in one window. */
export const MAX_QUERIES_PER_WINDOW = 60;

/** octokit's own pace, which a limit answer brings back. */
export const SLOW_QUERY_SPACING_MS = 1_000;

/**
 * How long one write may hold queries back, from the moment it is issued.
 * GitHub ends a request after ten seconds, so a longer silence means nothing.
 */
export const MAX_WRITE_HOLD_MS = 10_000;

const MS_PER_SECOND = 1_000;

/** All times are on the monotonic clock. */
interface QueryPace {
  /** When the last window's worth of queries left or will leave, in order. */
  readonly turns: number[];
  /** Each resolves once GitHub has answered the write or its hold ran out. */
  readonly openWrites: Set<Promise<void>>;
  slowUntil: number;
}

const paceByKey = new Map<string, QueryPace>();

function isIdle(pace: QueryPace, now: number): boolean {
  const lastTurn = pace.turns.at(-1) ?? -Infinity;
  const hasRecentTurn = lastTurn + QUERY_WINDOW_MS > now;
  return !hasRecentTurn && pace.slowUntil <= now && pace.openWrites.size === 0;
}

function getPace(key: string): QueryPace {
  const known = paceByKey.get(key);
  if (known !== undefined) {
    return known;
  }

  const now = performance.now();
  for (const [otherKey, other] of paceByKey) {
    if (isIdle(other, now)) {
      paceByKey.delete(otherKey);
    }
  }
  const pace = {
    turns: [],
    openWrites: new Set<Promise<void>>(),
    slowUntil: 0,
  };
  paceByKey.set(key, pace);
  return pace;
}

/** A slowed shared key puts every key under it back in one queue. */
function listPaces(key: string, sharedKey: string): QueryPace[] {
  const pace = getPace(key);
  const shared = paceByKey.get(sharedKey);
  if (shared === undefined || shared === pace) {
    return [pace];
  }

  const isSharedSlow = performance.now() < shared.slowUntil;
  return isSharedSlow ? [pace, shared] : [pace];
}

function findNextTurn(pace: QueryPace, now: number): number {
  const { turns, slowUntil } = pace;
  const lastTurn = turns.at(-1) ?? -Infinity;
  const spacingMs = now < slowUntil ? SLOW_QUERY_SPACING_MS : 0;
  const isWindowFull = turns.length === MAX_QUERIES_PER_WINDOW;
  const oldestTurn = (isWindowFull ? turns[0] : undefined) ?? -Infinity;
  return Math.max(now, lastTurn + spacingMs, oldestTurn + QUERY_WINDOW_MS);
}

/** How long the next query waits. It leaves no later than octokit's queue would send it. */
function reserveTurn(paces: readonly QueryPace[]): number {
  const now = performance.now();
  const nextTurns = paces.map((pace) => findNextTurn(pace, now));
  const turnAt = Math.max(...nextTurns);

  for (const { turns } of paces) {
    if (turns.length === MAX_QUERIES_PER_WINDOW) {
      turns.shift();
    }
    turns.push(turnAt);
  }
  return turnAt - now;
}

/** `sharedKey` names the queue a limit wider than the key slows. */
export async function waitForQueryTurn(
  key: string,
  sharedKey = key,
): Promise<void> {
  const { openWrites } = getPace(key);
  await Promise.all(openWrites);

  const paces = listPaces(key, sharedKey);
  const waitMs = reserveTurn(paces);
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

/** Holds the key's later queries back until the returned function is called. */
export function openWrite(key: string): () => void {
  const { openWrites } = getPace(key);
  const { promise, resolve } = Promise.withResolvers<void>();
  function closeWrite() {
    clearTimeout(timer);
    openWrites.delete(promise);
    resolve();
  }
  const timer = setTimeout(closeWrite, MAX_WRITE_HOLD_MS);
  openWrites.add(promise);
  return closeWrite;
}

/** Back to one a second, until a minute past the wait GitHub asked for. */
export function slowQueries(key: string, retryAfterSeconds: number): void {
  const pace = getPace(key);
  const retryAt = performance.now() + retryAfterSeconds * MS_PER_SECOND;
  pace.slowUntil = Math.max(pace.slowUntil, retryAt + QUERY_WINDOW_MS);
}
