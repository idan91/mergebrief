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

/** One send of one query. All times are on the monotonic clock. */
export interface QueryTurn {
  /** A limit answer moves it later while the query has not left. */
  dueAt: number;
  hasLeft: boolean;
}

interface QueryPace {
  /** Every turn still to leave and a window's worth before them, in order. */
  turns: QueryTurn[];
  /** Each resolves once GitHub has answered the write or its hold ran out. */
  readonly openWrites: Set<Promise<void>>;
  slowUntil: number;
}

const paceByKey = new Map<string, QueryPace>();

function isIdle(pace: QueryPace, now: number): boolean {
  const hasLiveTurn = pace.turns.some(
    ({ dueAt, hasLeft }) => !hasLeft || dueAt + QUERY_WINDOW_MS > now,
  );
  return !hasLiveTurn && pace.slowUntil <= now && pace.openWrites.size === 0;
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

/** When the next query may leave: no later than octokit's queue would send it. */
function findNextDueAt({ turns, slowUntil }: QueryPace): number {
  const now = performance.now();
  const lastDueAt = turns.at(-1)?.dueAt ?? -Infinity;
  const windowStart = turns.at(-MAX_QUERIES_PER_WINDOW)?.dueAt ?? -Infinity;
  const spacingMs = now < slowUntil ? SLOW_QUERY_SPACING_MS : 0;
  return Math.max(now, lastDueAt + spacingMs, windowStart + QUERY_WINDOW_MS);
}

function reserveTurn(pace: QueryPace): QueryTurn {
  const { turns } = pace;
  while (turns[0]?.hasLeft && turns[MAX_QUERIES_PER_WINDOW]?.hasLeft) {
    turns.shift();
  }

  const turn = { dueAt: findNextDueAt(pace), hasLeft: false };
  turns.push(turn);
  return turn;
}

export function isTurnDue(turn: QueryTurn): boolean {
  return turn.dueAt <= performance.now();
}

/** Looks again after each wait, since a limit answer may have moved the turn. */
export async function waitUntilDue(turn: QueryTurn): Promise<void> {
  while (!isTurnDue(turn)) {
    const waitMs = turn.dueAt - performance.now();
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

export async function waitForQueryTurn(key: string): Promise<QueryTurn> {
  const { openWrites } = getPace(key);
  await Promise.all(openWrites);

  const turn = reserveTurn(getPace(key));
  await waitUntilDue(turn);
  return turn;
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

/** Moves the turns given out at full speed a second apart, in their order. */
function spaceWaitingTurns(pace: QueryPace): void {
  const waiting = pace.turns.filter(({ hasLeft }) => !hasLeft);
  pace.turns = pace.turns.filter(({ hasLeft }) => hasLeft);
  for (const turn of waiting) {
    turn.dueAt = findNextDueAt(pace);
    pace.turns.push(turn);
  }
}

/** Back to one a second, until a minute past the wait GitHub asked for. */
export function slowQueries(key: string, retryAfterSeconds: number): void {
  const pace = getPace(key);
  const now = performance.now();
  const wasSlow = now < pace.slowUntil;
  const retryAt = now + retryAfterSeconds * MS_PER_SECOND;
  pace.slowUntil = Math.max(pace.slowUntil, retryAt + QUERY_WINDOW_MS);
  if (!wasSlow) {
    spaceWaitingTurns(pace);
  }
}
