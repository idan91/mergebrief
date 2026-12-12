// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { buildViewerQueryOptions } from "../queries";
import { ViewerStates, type ViewerState } from "../types";
import { useViewerOperator } from "./useViewerOperator";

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
  return renderHook(() => useViewerOperator(), { wrapper: Wrapper });
}

describe("useViewerOperator", () => {
  it("says the signed-in viewer is an Operator when the session says so", () => {
    const view = renderWithViewer({
      kind: ViewerStates.SIGNED_IN,
      login: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
      operator: true,
    });

    expect(view.result.current).toBe(true);
  });

  it("says no for a viewer who is not one, signed out or unread", () => {
    const member = renderWithViewer({
      kind: ViewerStates.SIGNED_IN,
      login: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
      operator: false,
    });
    const signedOut = renderWithViewer({ kind: ViewerStates.SIGNED_OUT });
    const unread = renderWithViewer({ kind: ViewerStates.UNKNOWN });

    expect(member.result.current).toBe(false);
    expect(signedOut.result.current).toBe(false);
    expect(unread.result.current).toBe(false);
  });
});
