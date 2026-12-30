import { TicketUnreadReasons } from "../../../types";
import type { ReadResult } from "../read-failure";

/** Requests Notion may still owe an answer for lists no walk has come to yet. */
const MAX_READS_AHEAD_IN_FLIGHT = 3;
/** Notion counts requests per 60-second window. */
const RATE_WINDOW_MS = 60_000;
/** A quarter of the 180 requests a minute Notion's smaller plans allow; the rest stays for what each walk needs now. */
const MAX_READS_AHEAD_PER_WINDOW = 45;

export function isRateLimited(answer: ReadResult<unknown>): boolean {
  return !answer.ok && answer.error.reason === TicketUnreadReasons.RATE_LIMITED;
}

/**
 * What reading ahead may cost Notion, shared by every ticket this process
 * reads. A read that finds no room is not queued: the walk asks for that list
 * itself when it gets there.
 */
export class ReadAheadBudget {
  private inFlight = 0;
  private startTimes: number[] = [];
  private pausedUntil = 0;

  /** Takes one read's place; every `true` is given back with `finish`. */
  tryStart(): boolean {
    const now = Date.now();
    const windowStart = now - RATE_WINDOW_MS;
    this.startTimes = this.startTimes.filter((time) => time > windowStart);

    const hasRoom =
      now >= this.pausedUntil &&
      this.inFlight < MAX_READS_AHEAD_IN_FLIGHT &&
      this.startTimes.length < MAX_READS_AHEAD_PER_WINDOW;
    if (!hasRoom) {
      return false;
    }
    this.inFlight += 1;
    this.startTimes.push(now);
    return true;
  }

  finish(): void {
    this.inFlight -= 1;
  }

  /** Stops new reads ahead until a refused request's wait is over, or for a whole window when Notion named none. */
  pauseAfter(answer: ReadResult<unknown>): void {
    if (answer.ok || !isRateLimited(answer)) {
      return;
    }
    const waitMs = answer.error.retryAfterMs ?? RATE_WINDOW_MS;
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + waitMs);
  }
}

export const PROCESS_READ_AHEAD_BUDGET = new ReadAheadBudget();
