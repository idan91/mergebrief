import type { MentionSource, ReplyResult, ResolveThreadResult } from "./types";

/** Scrolls to a chunk, or to the row a thread sits under. */
export type ThreadChunkJump = (
  chunkId: string,
  target?: { rowId: string; threadId: number },
) => void;

/** Jump to the briefed revision an outdated thread was anchored on. */
export interface ThreadRevisionJump {
  /** Briefed revision head SHAs a thread anchor can navigate to. */
  readonly knownHeads: ReadonlySet<string>;
  /** The head of the revision on screen. */
  readonly currentHeadSha: string;
  readonly returnTo?:
    | { threadId: number; anchor: string; top: number }
    | undefined;
  readonly onJump: (anchorSha: string, threadId: number) => void;
}

/** Absent from a plan means no resolve affordance renders at all. */
export interface ConversationResolutionPlan {
  /**
   * Display-only; GitHub enforces at mutation time. From the PR-meta payload
   * only: the list payload's `viewerCanResolve` is authorship-only, so a
   * false there is not a capability denial.
   */
  readonly canResolve: boolean;
  readonly setResolved: (
    rootCommentId: number,
    resolved: boolean,
  ) => Promise<ResolveThreadResult>;
  /** After a 403 the cached capability is suspect; re-read it. */
  readonly refetchCapability: () => void;
}

export interface ThreadResolutionWiring extends ConversationResolutionPlan {
  /** The row changes variant from refetched truth, never an optimistic edit. */
  readonly refetchConversation: () => void;
}

export interface ThreadComposerWiring {
  /** Why replying is off; absent = writable. */
  readonly readOnlyReason?: string | undefined;
  readonly post: (rootCommentId: number, body: string) => Promise<ReplyResult>;
  readonly onPosted: () => void;
  /** The conversation's mention source; a thread's own participants rank first. */
  readonly mentionSource?: MentionSource;
  readonly revisionJump?: ThreadRevisionJump;
  readonly resolution?: ThreadResolutionWiring;
}
