import { Concerns, Roles } from "brief-core/types";
import { vi } from "vitest";

import type { BriefChunk } from "../brief/model";

import type { PrConversation } from "./types";
import type { ThreadComposerWiring } from "./wiring";

export function buildConversation(
  parts: Partial<
    Pick<PrConversation, "threads" | "reviews" | "prComments">
  > = {},
): PrConversation {
  return {
    threads: [],
    reviews: [],
    prComments: [],
    hasMoreThreads: false,
    hasMoreReviews: false,
    hasMorePrComments: false,
    ...parts,
  };
}

export function stubThreadComposer(): ThreadComposerWiring {
  return {
    post: vi.fn<ThreadComposerWiring["post"]>(async () => ({
      kind: "posted",
      commentId: 1,
    })),
    onPosted: vi.fn<ThreadComposerWiring["onPosted"]>(),
  };
}

/** A chunk whose diff adds lines 10 to 12 of src/a.ts below one context line. */
export function stubChunk(overrides: Partial<BriefChunk> = {}): BriefChunk {
  return {
    id: "c1",
    changeGroupId: "g1",
    file: "src/a.ts",
    concern: Concerns.IMPLEMENTATION,
    role: Roles.CORE,
    loc: { added: 3, deleted: 0 },
    addedRanges: [{ start: 10, end: 12 }],
    removedRanges: [],
    riskSurface: [],
    diff: [
      { kind: "ctx", content: "a", oldLine: 9, newLine: 9 },
      { kind: "add", content: "b", newLine: 10 },
      { kind: "add", content: "c", newLine: 11 },
      { kind: "add", content: "d", newLine: 12 },
    ],
    ...overrides,
  };
}

/** One line thread per author at src/a.ts:10, the line the Brief's `makeChunk` adds. */
export function makeConversation(authors: readonly string[]): PrConversation {
  return buildConversation({
    threads: authors.map((login, index) => ({
      rootCommentId: 9000 + index,
      path: "src/a.ts",
      line: 10,
      side: "RIGHT",
      subjectType: "LINE",
      isResolved: false,
      isOutdated: false,
      comments: [
        {
          commentId: 9000 + index,
          author: { login, isBot: false },
          body: login,
          createdAt: "2026-08-01T00:00:00Z",
          url: `https://example.test/c/${9000 + index}`,
        },
      ],
      hasMoreComments: false,
    })),
  });
}
