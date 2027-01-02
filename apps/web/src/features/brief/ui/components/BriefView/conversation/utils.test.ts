// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeChunk } from "@web/features/brief/test-utils";
import { makeConversation } from "@web/features/conversation/test-utils";
import type { PrConversation } from "@web/features/conversation/types";
import {
  deriveConversationByChunk,
  deriveHiddenThreadsByFile,
  deriveLineThreadsByFile,
  deriveUnfilteredDigestInput,
  focusConversationHeading,
} from "./utils";

const CHUNKS = [makeChunk()];

function makeOffChunkConversation(): PrConversation {
  const conversation = makeConversation(["alice"]);
  return {
    ...conversation,
    threads: conversation.threads.map((thread) => ({ ...thread, line: 99 })),
  };
}

function stubRowsInput(conversationData: PrConversation | undefined) {
  return {
    conversationData,
    conversationFilter: undefined,
    readingOrderedChunks: CHUNKS,
    submittedReviewIds: [77],
    briefGeneratedAt: undefined,
  };
}

let frames: FrameRequestCallback[] = [];

function runFrames(count: number) {
  for (let ran = 0; ran < count; ran += 1) {
    const frame = frames.shift();
    if (frame === undefined) {
      return;
    }
    frame(0);
  }
}

beforeEach(() => {
  frames = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => {
    frames.push(frame);
    return frames.length;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("focusConversationHeading", () => {
  it("scrolls to the row and focuses its heading a frame later", () => {
    const row = document.createElement("section");
    const heading = document.createElement("button");
    heading.id = "conversation-heading";
    row.scrollIntoView = vi.fn();
    row.append(heading);
    document.body.append(row);

    focusConversationHeading();
    expect(document.activeElement).not.toBe(heading);
    runFrames(1);

    expect(row.scrollIntoView).toHaveBeenCalledWith({ block: "start" });
    expect(document.activeElement).toBe(heading);
  });
});

describe("deriveConversationByChunk", () => {
  it("is absent until the conversation resolves", () => {
    expect(deriveConversationByChunk(stubRowsInput(undefined))).toBeUndefined();
  });
});

describe("deriveUnfilteredDigestInput", () => {
  it("is absent until the conversation resolves", () => {
    expect(
      deriveUnfilteredDigestInput(stubRowsInput(undefined)),
    ).toBeUndefined();
  });
});

describe("deriveHiddenThreadsByFile", () => {
  it("is absent without a digest input", () => {
    expect(deriveHiddenThreadsByFile(undefined)).toBeUndefined();
  });

  it("lists a thread on a line no chunk renders under its file", () => {
    const input = deriveUnfilteredDigestInput(
      stubRowsInput(makeOffChunkConversation()),
    );

    expect(deriveHiddenThreadsByFile(input)?.get("src/a.ts")).toHaveLength(1);
  });

  it("leaves out a thread a chunk already renders", () => {
    const input = deriveUnfilteredDigestInput(
      stubRowsInput(makeConversation(["alice"])),
    );

    expect(deriveHiddenThreadsByFile(input)?.get("src/a.ts")).toBeUndefined();
  });
});

describe("deriveLineThreadsByFile", () => {
  it("is absent without a digest input", () => {
    expect(deriveLineThreadsByFile(undefined)).toBeUndefined();
  });
});
