// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ViewerStates, type ViewerState } from "../types";
import { mountWithViewer } from "./test-utils";
import { useViewerSignIn } from "./useViewerSignIn";

const fetchMock = vi.fn<typeof fetch>();

const SIGNED_IN: ViewerState = {
  kind: ViewerStates.SIGNED_IN,
  id: "4012345",
  login: "octocat",
  avatarUrl: "https://avatars.example/octocat.png",
  operator: true,
  signedInAt: "2026-12-10T03:00:00.000Z",
};

describe("useViewerSignIn", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("reads who signed in and when from the cached session, with no request", () => {
    const view = mountWithViewer(useViewerSignIn, SIGNED_IN);

    expect(view.result.current.readCached()).toStrictEqual({
      id: "4012345",
      login: "octocat",
      signedInAtMs: Date.parse("2026-12-10T03:00:00.000Z"),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads nobody from a signed-out or unread session", () => {
    const signedOut = mountWithViewer(useViewerSignIn, {
      kind: ViewerStates.SIGNED_OUT,
    });
    const unread = mountWithViewer(useViewerSignIn);

    expect(signedOut.result.current.readCached()).toBeUndefined();
    expect(unread.result.current.readCached()).toBeUndefined();
  });

  it("asks the server again for a fresh reading, whatever is cached", async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        viewer: { id: "777", login: "hubot", avatarUrl: "https://a/777" },
        operator: true,
        signedInAt: "2026-12-10T04:00:00.000Z",
      }),
    );
    const view = mountWithViewer(useViewerSignIn, SIGNED_IN);

    const fresh = await view.result.current.readFresh();

    expect(fresh).toStrictEqual({
      id: "777",
      login: "hubot",
      signedInAtMs: Date.parse("2026-12-10T04:00:00.000Z"),
    });
    expect(view.result.current.readCached()?.id).toBe("777");
  });

  it("answers nobody when the fresh read is signed out or fails", async () => {
    const view = mountWithViewer(useViewerSignIn, SIGNED_IN);

    fetchMock.mockResolvedValueOnce(Response.json({}, { status: 401 }));
    expect(await view.result.current.readFresh()).toBeUndefined();

    fetchMock.mockRejectedValueOnce(new TypeError("network"));
    expect(await view.result.current.readFresh()).toBeUndefined();
  });
});
