// When a GraphQL query may leave. octokit would queue queries with the writes,
// one a second; here a key's queries leave at once, but never more in a minute
// than that queue lets through, and never ahead of a write issued before them.

const QUERY_WINDOW_MS = 60_000;

/** The most queries octokit's write queue starts in one window. */
export const MAX_QUERIES_PER_WINDOW = 60;

/**
 * The most that all keys under one shared key send in a window, however many
 * they are. GitHub allows 2,000 points a minute, a query is one, and it does
 * not say whose they are: two processes at 200, each query tried four times,
 * stay under that.
 */
export const MAX_SHARED_QUERIES_PER_WINDOW = 200;

/**
 * GitHub also allows sixty seconds of GraphQL CPU time a minute, and says to
 * estimate it from response times. It does not say whose minute that is, so
 * all keys share one. This is what lowers the shared limit when GitHub answers
 * slowly: if GitHub counts each installation apart, `findSharedLimit` can
 * return `MAX_SHARED_QUERIES_PER_WINDOW` at once.
 */
const MAX_ANSWER_MS_PER_WINDOW = 60_000;

/** How many of the last answers the mean response time is taken over. */
const ANSWERS_KEPT = 60;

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
  /** When the latest queries left or will leave, ascending. */
  readonly turns: number[];
  /** How long GitHub took over the last queries. */
  readonly answerMs: number[];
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

function dropIdlePaces(): void {
  const now = performance.now();
  for (const [key, pace] of paceByKey) {
    if (isIdle(pace, now)) {
      paceByKey.delete(key);
    }
  }
}

function getPace(key: string): QueryPace {
  const known = paceByKey.get(key);
  if (known !== undefined) {
    return known;
  }

  const pace = {
    turns: [],
    answerMs: [],
    openWrites: new Set<Promise<void>>(),
    slowUntil: 0,
  };
  paceByKey.set(key, pace);
  return pace;
}

/** Where a new key comes in; never while a turn is reserved on two paces. */
function openPace(key: string): QueryPace {
  if (!paceByKey.has(key)) {
    dropIdlePaces();
  }
  return getPace(key);
}

/**
 * As many queries as fit GitHub's minute of CPU time at the pace it now
 * answers. Never under one key's own share, and no more than that until GitHub
 * has answered.
 */
function findSharedLimit({ answerMs }: QueryPace): number {
  if (answerMs.length === 0) {
    return MAX_QUERIES_PER_WINDOW;
  }

  const totalMs = answerMs.reduce((sum, ms) => sum + ms, 0);
  const meanMs = totalMs / answerMs.length;
  const fitting = Math.floor(MAX_ANSWER_MS_PER_WINDOW / meanMs);
  return Math.min(
    Math.max(fitting, MAX_QUERIES_PER_WINDOW),
    MAX_SHARED_QUERIES_PER_WINDOW,
  );
}

function findNextTurn(pace: QueryPace, limit: number, now: number): number {
  const { turns, slowUntil } = pace;
  const latestTurn = turns.at(-1) ?? -Infinity;
  const spacedAt =
    now < slowUntil ? latestTurn + SLOW_QUERY_SPACING_MS : -Infinity;
  const windowEnd = (turns.at(-limit) ?? -Infinity) + QUERY_WINDOW_MS;
  return Math.max(now, spacedAt, windowEnd);
}

function addTurn({ turns }: QueryPace, turnAt: number): void {
  turns.push(turnAt);
  turns.sort((left, right) => left - right);
  if (turns.length > MAX_SHARED_QUERIES_PER_WINDOW) {
    turns.shift();
  }
}

/**
 * How long the next query waits. Taken on arrival, whatever the limits, a turn
 * is never later than one queue of `MAX_QUERIES_PER_WINDOW` would give it.
 */
function reserveTurn(key: string, sharedKey: string): number {
  const now = performance.now();
  const shared = getPace(sharedKey);
  const pace = getPace(key);
  const ownTurn = findNextTurn(pace, MAX_QUERIES_PER_WINDOW, now);
  if (pace === shared) {
    addTurn(pace, ownTurn);
    return ownTurn - now;
  }

  const sharedTurn = findNextTurn(shared, findSharedLimit(shared), now);
  const turnAt = Math.max(ownTurn, sharedTurn);
  addTurn(pace, turnAt);
  addTurn(shared, turnAt);
  return turnAt - now;
}

/** `sharedKey` names the queue that a limit wider than the key slows. */
export async function waitForQueryTurn(
  key: string,
  sharedKey = key,
): Promise<void> {
  const { openWrites } = openPace(key);
  await Promise.all(openWrites);

  const waitMs = reserveTurn(key, sharedKey);
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

/** Tells the shared key how long GitHub took over one of its queries. */
export function recordAnswerTime(sharedKey: string, answerMs: number): void {
  const pace = getPace(sharedKey);
  pace.answerMs.push(answerMs);
  if (pace.answerMs.length > ANSWERS_KEPT) {
    pace.answerMs.shift();
  }
}

/** Holds the key's later queries back until the returned function is called. */
export function openWrite(key: string): () => void {
  const { openWrites } = openPace(key);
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
