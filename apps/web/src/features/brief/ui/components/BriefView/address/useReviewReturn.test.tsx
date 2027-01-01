// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { createReviewFlowStore } from "@web/features/review/session";
import { appI18n } from "@web/i18n/I18nProvider";
import { HISTORY_KEY, HISTORY_INDEX } from "@web/utils/review-return";
import { createChunkWindowRegistry } from "../reading/chunk-windows";
import { useReviewReturn } from "./useReviewReturn";

const router = {
  history: {
    location: { state: { [HISTORY_KEY]: "same", [HISTORY_INDEX]: 0 } },
    flush: vi.fn(),
  },
  subscribe: () => vi.fn(),
};
vi.mock("@tanstack/react-router", async (load) => ({
  ...(await load<object>()),
  useRouter: () => router,
}));

it("restores reopened evidence when the passage kept the current URL", async () => {
  const flow = createReviewFlowStore(
    {
      saveComment: async () => true,
      updateComment: async () => true,
      deleteComment: vi.fn(),
      toggleComment: vi.fn(),
      reanchorComment: () => true,
    },
    appI18n.t,
  );
  const windows = { current: createChunkWindowRegistry() };
  const { result } = renderHook(() =>
    useReviewReturn("brief", flow, vi.fn(), windows, vi.fn()),
  );
  const container = document.createElement("div");
  container.dataset["revisionEvidence"] = "effect";
  const original = document.createElement("button");
  original.dataset["changeReturn"] = "line";
  container.append(original);
  document.body.append(container);
  try {
    original.focus();
    act(() => {
      result.current.detour(() => true, "line", "Delay");
    });
    const disclosure = document.createElement("button");
    disclosure.setAttribute("aria-expanded", "false");
    const remounted = document.createElement("button");
    remounted.dataset["changeReturn"] = "line";
    Object.defineProperty(remounted, "getClientRects", {
      value: () => [new DOMRect()],
    });
    disclosure.addEventListener("click", () => {
      container.replaceChildren(remounted);
    });
    container.replaceChildren(disclosure);
    act(() => result.current.returnToExplanation());
    await waitFor(() => expect(document.activeElement).toBe(remounted));
  } finally {
    container.remove();
  }
});
