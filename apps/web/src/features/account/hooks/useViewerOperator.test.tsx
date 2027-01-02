// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { ViewerStates } from "../types";
import { mountWithViewer } from "./test-utils";
import { useViewerOperator } from "./useViewerOperator";

describe("useViewerOperator", () => {
  it("says the signed-in viewer is an Operator when the session says so", () => {
    const view = mountWithViewer(useViewerOperator, {
      kind: ViewerStates.SIGNED_IN,
      login: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
      operator: true,
    });

    expect(view.result.current).toBe(true);
  });

  it("says no for a viewer who is not one, signed out or unread", () => {
    const member = mountWithViewer(useViewerOperator, {
      kind: ViewerStates.SIGNED_IN,
      login: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
      operator: false,
    });
    const signedOut = mountWithViewer(useViewerOperator, {
      kind: ViewerStates.SIGNED_OUT,
    });
    const unread = mountWithViewer(useViewerOperator, {
      kind: ViewerStates.UNKNOWN,
    });

    expect(member.result.current).toBe(false);
    expect(signedOut.result.current).toBe(false);
    expect(unread.result.current).toBe(false);
  });
});
