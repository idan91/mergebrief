// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getRouter } from "./router";

const nativeScrollTo = window.scrollTo;

afterEach(() => {
  vi.unstubAllGlobals();
  window.scrollTo = nativeScrollTo;
});

describe("getRouter", () => {
  it("places the scroll position of a page it opens without animating", async () => {
    const scrollTo = vi.fn<(options?: ScrollToOptions) => void>();
    window.scrollTo = scrollTo;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json({}))),
    );
    const router = getRouter();
    router.update({
      ...router.options,
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    await router.load();

    render(
      <QueryClientProvider client={router.options.context.queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(scrollTo).toHaveBeenCalled();
    });
    const behaviors = scrollTo.mock.calls.map(([options]) => options?.behavior);
    expect(new Set(behaviors)).toEqual(new Set(["instant"]));
  });
});
