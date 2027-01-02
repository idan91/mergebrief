// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { ViewerStates } from "../types";
import { mountWithViewer } from "./test-utils";
import { useViewerId } from "./useViewerId";

describe("useViewerId", () => {
  it("reads the signed-in viewer's GitHub id from the session", () => {
    const view = mountWithViewer(useViewerId, {
      kind: ViewerStates.SIGNED_IN,
      id: "4012345",
      login: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
      operator: true,
    });

    expect(view.result.current).toBe("4012345");
  });

  it("names no one when signed out", () => {
    const view = mountWithViewer(useViewerId, {
      kind: ViewerStates.SIGNED_OUT,
    });

    expect(view.result.current).toBeUndefined();
  });
});
