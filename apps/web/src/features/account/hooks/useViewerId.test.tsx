// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { buildViewerQueryOptions } from "../queries";
import { ViewerStates, type ViewerState } from "../types";
import { useViewerId } from "./useViewerId";

export interface WrapperProps {
  children: ReactNode;
}

function renderWithViewer(viewer: ViewerState) {
  const client = new QueryClient();
  client.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  function Wrapper({ children }: WrapperProps) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  return renderHook(() => useViewerId(), { wrapper: Wrapper });
}

describe("useViewerId", () => {
  it("reads the signed-in viewer's GitHub id from the session", () => {
    const view = renderWithViewer({
      kind: ViewerStates.SIGNED_IN,
      id: "4012345",
      login: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
      operator: true,
    });

    expect(view.result.current).toBe("4012345");
  });

  it("names no one when signed out", () => {
    const view = renderWithViewer({ kind: ViewerStates.SIGNED_OUT });

    expect(view.result.current).toBeUndefined();
  });
});
