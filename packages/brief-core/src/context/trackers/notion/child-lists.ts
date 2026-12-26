import type { ReadResult } from "../read-failure";
import { isRateLimited, type ReadAheadBudget } from "./read-ahead-budget";
import type {
  NotionBlockPage,
  NotionSession,
  NotionTransport,
} from "./transport";

/** One page of a block's children; the walk knows each by identity. */
export interface ChildList {
  readonly blockId: string;
  readonly cursor: string | undefined;
}

type ChildListAnswer = Promise<ReadResult<NotionBlockPage>>;

/** Lists one ticket may hold before its walk needs them: what a walk that stops early can waste. */
const MAX_LISTS_HELD_AHEAD = 6;

export interface ChildListsDeps {
  /** Answers what the walk needs now; waits out a rate limit. */
  readonly transport: NotionTransport;
  /** Answers what the walk may need later; never waits. */
  readonly aheadTransport: NotionTransport;
  readonly session: NotionSession;
  readonly budget: ReadAheadBudget;
}

/**
 * The child lists of one ticket. The list the walk needs is asked for at once,
 * whatever the budget says; the next ones are asked for early while the budget
 * has room. A list read early is asked for again only when Notion refused it
 * for its rate limit.
 */
export class ChildLists {
  private readonly ahead = new Map<ChildList, ChildListAnswer>();
  private upcoming: readonly ChildList[] = [];

  constructor(private readonly deps: ChildListsDeps) {}

  /** `upcoming` is every list the walk is known to need after this one, in page order. */
  read(list: ChildList, upcoming: readonly ChildList[]): ChildListAnswer {
    const early = this.ahead.get(list);
    this.ahead.delete(list);
    const answer =
      early === undefined ? this.ask(list) : this.settle(list, early);

    this.upcoming = upcoming;
    this.askAhead();
    return answer;
  }

  private ask(list: ChildList): ChildListAnswer {
    const { transport, session } = this.deps;
    return transport.listBlockChildren(session, list.blockId, list.cursor);
  }

  private async settle(
    list: ChildList,
    early: ChildListAnswer,
  ): ChildListAnswer {
    const answer = await early;
    return isRateLimited(answer) ? this.ask(list) : answer;
  }

  private askAhead(): void {
    for (const list of this.upcoming) {
      if (this.ahead.has(list)) {
        continue;
      }
      const holdsEnough = this.ahead.size >= MAX_LISTS_HELD_AHEAD;
      if (holdsEnough || this.deps.session.signal.aborted) {
        return;
      }
      if (!this.deps.budget.tryStart()) {
        return;
      }
      const answer = this.askEarly(list);
      // A throw belongs to the walk that reaches this list; one that never does must not end the process.
      answer.catch(() => undefined);
      this.ahead.set(list, answer);
    }
  }

  private async askEarly(list: ChildList): ChildListAnswer {
    const { aheadTransport, session, budget } = this.deps;
    try {
      const answer = await aheadTransport.listBlockChildren(
        session,
        list.blockId,
        list.cursor,
      );
      budget.pauseAfter(answer);
      return answer;
    } finally {
      budget.finish();
      this.askAhead();
    }
  }
}
