// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConversationPlan } from "@web/features/conversation";
import { mountBriefView } from "@web/features/brief/test-utils";

const nativeScrollTo = window.scrollTo;

/** Longer than a chunk key's scroll takes to land. */
const PAST_A_KEY_SCROLL_MS = 300;

/** Where the Conversation heading's own scroll leaves the page. */
const CONVERSATION_TOP = 4000;

/** Down the page, where Scroll to top has somewhere to go. */
const READING_TOP = 600;

let scrollY = 0;

// A page that is where it was last scrolled to, as a browser's is.
beforeEach(() => {
  scrollY = 0;
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    get: () => scrollY,
  });
  window.scrollTo = vi.fn((options?: ScrollToOptions | number) => {
    const top = typeof options === "object" ? options.top : undefined;
    scrollY = top ?? scrollY;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  window.scrollTo = nativeScrollTo;
  window.sessionStorage.clear();
});

async function waitPast(waitMs: number): Promise<void> {
  await act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve, waitMs);
      }),
  );
}

function stubPlan(): ConversationPlan {
  const plan = {
    queryOptions: {
      queryKey: ["conversation", "42", 7],
      queryFn: async () => ({
        kind: "ready",
        conversation: {
          threads: [],
          reviews: [],
          prComments: [],
          hasMoreThreads: false,
          hasMoreReviews: false,
          hasMorePrComments: false,
        },
      }),
      retry: false,
    },
    postReply: vi.fn(),
  };
  // Structural stand-in for the real plan (test-only escape hatch).
  return plan as unknown as ConversationPlan;
}

describe("BriefView, a command that scrolls the page during a key scroll", () => {
  it("leaves the page where C put the Conversation heading", async () => {
    await mountBriefView({ conversation: stubPlan() });
    await waitFor(() =>
      expect(document.getElementById("conversation-heading")).not.toBeNull(),
    );
    vi.mocked(window.scrollTo).mockClear();

    fireEvent.keyDown(window, { key: "j" });
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalled());
    const scrollIntoView = vi
      .spyOn(Element.prototype, "scrollIntoView")
      .mockImplementation(() => {
        scrollY = CONVERSATION_TOP;
      });
    fireEvent.keyDown(window, { key: "c" });
    await waitPast(PAST_A_KEY_SCROLL_MS);

    const heading = document.getElementById("conversation-heading");
    expect(scrollIntoView.mock.contexts).toContain(heading);
    expect(document.activeElement).toBe(heading);
    expect(window.scrollY).toBe(CONVERSATION_TOP);
  });

  it("leaves the page at the top after Enter on Scroll to top", async () => {
    await mountBriefView();
    const toTop = (
      await screen.findAllByRole("button", { name: "Scroll to top" })
    )[0]!;
    scrollY = READING_TOP;
    vi.mocked(window.scrollTo).mockClear();

    fireEvent.keyDown(window, { key: "j" });
    await waitFor(() => expect(window.scrollTo).toHaveBeenCalled());
    fireEvent.keyDown(toTop, { key: "Enter" });
    fireEvent.click(toTop);
    await waitPast(PAST_A_KEY_SCROLL_MS);

    expect(window.scrollTo).toHaveBeenLastCalledWith({
      top: 0,
      behavior: "smooth",
    });
    expect(window.scrollY).toBe(0);
  });
});
