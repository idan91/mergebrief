// One GitHub walk per credential at a time: a cold brief page fans out several
// gated reads at once, and each would otherwise paginate the same listings.
import type { Result } from "types/utils";

export interface WalkAsker {
  /** The credential the walk runs on. */
  readonly key: string;
  /** The asker's reads give up early, because its caller asks again itself. */
  readonly isQuick: boolean;
}

interface RunningWalk<Resolution> {
  readonly walk: Promise<Resolution>;
  readonly isQuick: boolean;
}

export type WalkSharer<Resolution> = (
  asker: WalkAsker,
  startWalk: () => Promise<Resolution>,
) => Promise<Resolution>;

/**
 * Joins the credential's running walk, or starts one. An asker that waits
 * never takes the failure of a walk that gave up early: it walks again with
 * its own patience.
 */
export function createWalkSharer<
  Resolution extends Result<unknown, unknown>,
>(): WalkSharer<Resolution> {
  const running = new Map<string, RunningWalk<Resolution>>();

  async function shareWalk(
    asker: WalkAsker,
    startWalk: () => Promise<Resolution>,
  ): Promise<Resolution> {
    const { key, isQuick } = asker;
    const joined = running.get(key);
    if (joined !== undefined) {
      const resolved = await joined.walk;
      const gaveUpEarly = !resolved.ok && joined.isQuick && !isQuick;
      return gaveUpEarly ? shareWalk(asker, startWalk) : resolved;
    }

    const walk = startWalk();
    running.set(key, { walk, isQuick });
    try {
      return await walk;
    } finally {
      running.delete(key);
    }
  }
  return shareWalk;
}
