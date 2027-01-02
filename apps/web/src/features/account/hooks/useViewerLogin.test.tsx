// @vitest-environment jsdom
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ViewerStates } from "../types";
import { mountWithViewer } from "./test-utils";
import { useViewerLogin } from "./useViewerLogin";

describe("useViewerLogin", () => {
  afterEach(cleanup);

  it("reads the signed-in viewer's login from the session", () => {
    const view = mountWithViewer(useViewerLogin, {
      kind: ViewerStates.SIGNED_IN,
      login: "octocat",
      avatarUrl: "https://avatars.example/octocat.png",
      operator: false,
    });

    expect(view.result.current).toBe("octocat");
  });

  it("names no one when signed out", () => {
    const view = mountWithViewer(useViewerLogin, {
      kind: ViewerStates.SIGNED_OUT,
    });

    expect(view.result.current).toBeUndefined();
  });
});
