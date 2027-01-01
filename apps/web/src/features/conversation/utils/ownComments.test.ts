// Server-backed threads win on exact review-id joins while local records retain links.
// Matching drafts must become submitted so a missed local flip cannot resurrect a post.
import type { ConversationCommentView } from "contract";
import {
  CommentAnchorKinds,
  DiffSides,
  DraftCommentStatuses,
  ReviewCommentSides,
  ThreadSubjectTypes,
  type DiffSide,
  type DraftCommentStatus,
  type Mutable,
  type ReviewCommentSide,
} from "types";
import { describe, expect, it } from "vitest";
import { type ReviewComment } from "@web/features/review/utils";
import { type ConversationThread } from "../types";
import {
  demotedSubmittedCommentIds,
  reconcileOwnComments,
} from "./ownComments";

function localComment(overrides: {
  id: string;
  file?: string;
  side?: DiffSide;
  startLine?: number;
  endLine?: number;
  body?: string;
  status?: DraftCommentStatus;
}): ReviewComment {
  return {
    id: overrides.id,
    anchor: {
      kind: CommentAnchorKinds.LINE,
      chunkId: "c1",
      file: overrides.file ?? "src/a.ts",
      side: overrides.side ?? DiffSides.NEW,
      startLine: overrides.startLine ?? 11,
      endLine: overrides.endLine ?? 11,
      rowIds: ["c1:3"],
      selectedText: "added line",
    },
    body: overrides.body ?? "my note",
    status: overrides.status ?? DraftCommentStatuses.SUBMITTED,
    collapsed: false,
  };
}

function serverThread(overrides: {
  rootCommentId: number;
  path?: string;
  line?: number;
  side?: ReviewCommentSide;
  reviewId?: number;
  body?: string;
}): ConversationThread {
  const rootComment: Mutable<ConversationCommentView> = {
    commentId: overrides.rootCommentId,
    author: { login: "me", isBot: false },
    body: overrides.body ?? "my note",
    createdAt: "2026-07-07T10:00:00Z",
    url: `https://example.test/c/${overrides.rootCommentId}`,
  };

  if (overrides.reviewId !== undefined) {
    rootComment.reviewId = overrides.reviewId;
  }

  return {
    rootCommentId: overrides.rootCommentId,
    path: overrides.path ?? "src/a.ts",
    line: overrides.line ?? 11,
    side: overrides.side ?? ReviewCommentSides.RIGHT,
    subjectType: ThreadSubjectTypes.LINE,
    isResolved: false,
    isOutdated: false,
    comments: [rootComment],
    hasMoreComments: false,
  };
}

const MY_REVIEW = 4_647_663_464;

describe("reconcileOwnComments", () => {
  it("links submitted locals to own threads by recorded review id", () => {
    const result = reconcileOwnComments(
      [localComment({ id: "local-1" })],
      [
        serverThread({ rootCommentId: 9001, reviewId: MY_REVIEW }),
        serverThread({
          rootCommentId: 9002,
          reviewId: 111,
          line: 12,
          body: "someone else",
        }),
      ],
      [MY_REVIEW],
    );
    expect([...result.ownThreadIds]).toEqual([9001]);
    expect(result.resurrectedDraftIds).toEqual([]);
  });

  it("joins on path, line and side with old-side mapped to LEFT", () => {
    const result = reconcileOwnComments(
      [
        localComment({
          id: "left-1",
          side: DiffSides.OLD,
          endLine: 20,
          status: DraftCommentStatuses.DRAFT,
        }),
        localComment({
          id: "right-1",
          side: DiffSides.NEW,
          endLine: 11,
          status: DraftCommentStatuses.DRAFT,
        }),
      ],
      [
        serverThread({
          rootCommentId: 9001,
          side: ReviewCommentSides.LEFT,
          line: 20,
          reviewId: MY_REVIEW,
        }),
        serverThread({
          rootCommentId: 9002,
          side: ReviewCommentSides.RIGHT,
          line: 11,
          reviewId: MY_REVIEW,
        }),
      ],
      [MY_REVIEW],
    );
    expect(result.resurrectedDraftIds).toEqual(["left-1", "right-1"]);
  });

  it("marks matching local drafts submitted after a missed flip", () => {
    // The submit landed on GitHub but the sessionStorage flip was lost
    // (navigate-away mid-request). After the first refetch the server-backed
    // record wins: the draft must NOT re-ship on the next submit.
    const result = reconcileOwnComments(
      [
        localComment({
          id: "ghost-draft",
          status: DraftCommentStatuses.DRAFT,
        }),
      ],
      [serverThread({ rootCommentId: 9001, reviewId: MY_REVIEW })],
      [MY_REVIEW],
    );
    expect(result.resurrectedDraftIds).toEqual(["ghost-draft"]);
  });

  it("prioritizes exact body matches over earlier fallback candidates", () => {
    // Two locals share one anchor; only ONE server thread exists and its
    // body exactly matches the LATER draft. The earlier local must not
    // steal it via fallback, the exact match wins, so the posted draft
    // flips (missed-flip closure) and the unposted one stays a draft.
    const result = reconcileOwnComments(
      [
        localComment({
          id: "unposted",
          status: DraftCommentStatuses.DRAFT,
          body: "different note",
        }),
        localComment({
          id: "posted",
          status: DraftCommentStatuses.DRAFT,
          body: "exact note",
        }),
      ],
      [
        serverThread({
          rootCommentId: 9001,
          reviewId: MY_REVIEW,
          body: "exact note",
        }),
      ],
      [MY_REVIEW],
    );
    expect(result.resurrectedDraftIds).toEqual(["posted"]);
  });

  it("requires an exact side to join a thread", () => {
    const sideless: ConversationThread = {
      ...serverThread({ rootCommentId: 9001, reviewId: MY_REVIEW }),
    };
    const stripped = { ...sideless };
    delete (stripped as { side?: unknown }).side;
    const result = reconcileOwnComments(
      [localComment({ id: "draft-1", status: DraftCommentStatuses.DRAFT })],
      [stripped],
      [MY_REVIEW],
    );
    // The thread is still OWN (review-id join) but no local record joins it.
    expect(result.ownThreadIds.has(9001)).toBe(true);
    expect(result.resurrectedDraftIds).toEqual([]);
  });

  it("never claims a foreign thread", () => {
    const result = reconcileOwnComments(
      [localComment({ id: "local-1", endLine: 99 })],
      [serverThread({ rootCommentId: 9001, reviewId: 222 })],
      [MY_REVIEW],
    );
    expect(result.ownThreadIds.size).toBe(0);
    expect(result.resurrectedDraftIds).toEqual([]);
  });

  it("keeps a draft untouched when no own thread matches its anchor", () => {
    const result = reconcileOwnComments(
      [
        localComment({
          id: "still-draft",
          status: DraftCommentStatuses.DRAFT,
          endLine: 42,
        }),
      ],
      [serverThread({ rootCommentId: 9001, reviewId: MY_REVIEW, line: 11 })],
      [MY_REVIEW],
    );
    expect(result.resurrectedDraftIds).toEqual([]);
  });
});

describe("demotedSubmittedCommentIds display half", () => {
  it("demotes a submitted record whose own server thread renders", () => {
    expect(
      demotedSubmittedCommentIds(
        [
          localComment({
            id: "local-1",
            status: DraftCommentStatuses.SUBMITTED,
          }),
        ],
        [serverThread({ rootCommentId: 9001, reviewId: MY_REVIEW })],
      ),
    ).toEqual(new Set(["local-1"]));
  });

  it("never demotes drafts, and keeps unmatched submitted records", () => {
    expect(
      demotedSubmittedCommentIds(
        [
          localComment({ id: "draft-1", status: DraftCommentStatuses.DRAFT }),
          localComment({
            id: "other-line",
            status: DraftCommentStatuses.SUBMITTED,
            endLine: 40,
          }),
        ],
        [serverThread({ rootCommentId: 9001, reviewId: MY_REVIEW })],
      ),
    ).toEqual(new Set());
  });

  it("joins a file comment to a FILE thread on path only", () => {
    const local: ReviewComment = {
      id: "file-local",
      anchor: { kind: CommentAnchorKinds.FILE, file: "src/a.ts" },
      body: "on the file",
      status: DraftCommentStatuses.SUBMITTED,
      collapsed: false,
    };
    const rootComment: Mutable<ConversationCommentView> = {
      commentId: 9001,
      author: { login: "me", isBot: false },
      body: "on the file",
      createdAt: "2026-07-07T10:00:00Z",
      url: "https://example.test/c/9001",
      reviewId: MY_REVIEW,
    };
    const thread: ConversationThread = {
      rootCommentId: 9001,
      path: "src/a.ts",
      subjectType: ThreadSubjectTypes.FILE,
      isResolved: false,
      isOutdated: false,
      comments: [rootComment],
      hasMoreComments: false,
    };
    expect(demotedSubmittedCommentIds([local], [thread])).toEqual(
      new Set(["file-local"]),
    );
  });
});
