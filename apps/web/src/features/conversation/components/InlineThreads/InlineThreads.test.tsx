// @vitest-environment jsdom
import { appI18n } from "../../../../i18n/I18nProvider";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ReviewFlowProvider } from "@web/features/review/session";
import { stubReviewFlowStore } from "@web/features/review/test-utils";
import {
  buildConversation,
  stubChunk,
  stubThreadComposer,
} from "../../test-utils";
import { buildInlineThreads } from "../../utils/digest";
import type { ConversationThread } from "../../types";
import { InlineThreads } from ".";

afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

let nextId = 5000;
function thread(overrides: {
  line: number;
  login?: string;
  isBot?: boolean;
  isResolved?: boolean;
  body?: string;
}): ConversationThread {
  nextId += 1;
  return {
    rootCommentId: nextId,
    path: "src/a.ts",
    line: overrides.line,
    side: "RIGHT",
    subjectType: "LINE",
    isResolved: overrides.isResolved ?? false,
    isOutdated: false,
    comments: [
      {
        commentId: nextId,
        author: {
          login: overrides.login ?? "alice",
          isBot: overrides.isBot ?? false,
        },
        body: overrides.body ?? "a note",
        createdAt: "2026-07-01T10:00:00Z",
        url: `https://example.test/c/${nextId}`,
      },
    ],
    hasMoreComments: false,
  };
}

function renderInline(threads: ConversationThread[]) {
  const rows =
    buildInlineThreads({
      conversation: buildConversation({ threads }),
      chunks: [stubChunk()],
      ownThreadIds: new Set(),
    }).get("c1") ?? [];
  // The reply composer inside an expanded detail reads the session stores.
  const flowStore = stubReviewFlowStore();
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <ReviewFlowProvider store={flowStore}>
        <InlineThreads composer={stubThreadComposer()} rows={rows} />
      </ReviewFlowProvider>
    </QueryClientProvider>,
  );
}

describe("InlineThreads", () => {
  it("renders human threads as disclosures without a jump button", () => {
    renderInline([thread({ line: 10, body: "human inline note" })]);
    const row = screen.getByRole("button", { name: /human inline note/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.queryByRole("button", { name: "Jump to comment" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(screen.getByLabelText(/Reply \(posts to GitHub/)).toBeDefined();
  });

  it("aggregates bot threads into one disclosure per author", () => {
    renderInline([
      thread({ line: 10, login: "checkbot", isBot: true, body: "bot one" }),
      thread({ line: 11, login: "checkbot", isBot: true, body: "bot two" }),
    ]);
    const botRow = screen.getByRole("button", {
      name: /checkbot.*2 open threads/,
    });
    fireEvent.click(botRow);
    expect(screen.getByRole("button", { name: /bot one/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /bot two/ })).toBeDefined();
  });

  it("heads its list one level under the chunk card's heading", () => {
    renderInline([thread({ line: 10, body: "human inline note" })]);

    const heading = screen.getByRole("heading", {
      name: appI18n.t("conversation.inlineHeading"),
    });

    expect(heading.tagName).toBe("H4");
  });

  it("renders nothing for an empty row set", () => {
    const { container } = renderInline([]);
    expect(container.querySelector("section")).toBeNull();
  });
});
