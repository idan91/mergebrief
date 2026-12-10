// @vitest-environment jsdom
import { SignInOutcomes } from "contract";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeBroadcastChannel } from "@web/test/broadcast-channel";
import {
  announceSignInOutcome,
  listenForSignInOutcome,
  openSignInWindow,
} from "./sign-in-window";

interface OpenedStub {
  closed: boolean;
  opener: unknown;
  readonly location: { replace: ReturnType<typeof vi.fn> };
  readonly close: ReturnType<typeof vi.fn>;
}

function stubOpenedWindow(): OpenedStub {
  return {
    closed: false,
    opener: window,
    location: { replace: vi.fn() },
    close: vi.fn(),
  };
}

afterEach(() => {
  FakeBroadcastChannel.open.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("openSignInWindow", () => {
  it("opens blank, cuts the link back, then loads the separate-window sign-in", () => {
    const opened = stubOpenedWindow();
    const open = vi.spyOn(window, "open").mockReturnValue(opened as never);

    const signInWindow = openSignInWindow();

    expect(open).toHaveBeenCalledWith(
      "about:blank",
      "_blank",
      expect.stringContaining("popup"),
    );
    expect(opened.opener).toBeNull();
    expect(opened.location.replace).toHaveBeenCalledWith(
      `${window.location.origin}/api/auth/github?window=separate`,
    );
    expect(signInWindow?.isClosed()).toBe(false);
  });

  it("answers nothing when the browser blocks the window", () => {
    vi.spyOn(window, "open").mockReturnValue(null);

    expect(openSignInWindow()).toBeUndefined();
  });

  it("answers nothing for a window the browser hands back already closed", () => {
    const opened = stubOpenedWindow();
    opened.closed = true;
    vi.spyOn(window, "open").mockReturnValue(opened as never);

    expect(openSignInWindow()).toBeUndefined();
    expect(opened.location.replace).not.toHaveBeenCalled();
  });

  it("reports the window gone and closes it on request", () => {
    const opened = stubOpenedWindow();
    vi.spyOn(window, "open").mockReturnValue(opened as never);
    const signInWindow = openSignInWindow();

    opened.closed = true;
    signInWindow?.close();

    expect(signInWindow?.isClosed()).toBe(true);
    expect(opened.close).toHaveBeenCalledOnce();
  });
});

describe("the sign-in outcome channel", () => {
  beforeEach(() => {
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
  });

  it("carries an ended sign-in's outcome to a listening page", () => {
    const onOutcome = vi.fn();
    listenForSignInOutcome(onOutcome);

    announceSignInOutcome(SignInOutcomes.SIGNED_IN);

    expect(onOutcome).toHaveBeenCalledExactlyOnceWith(SignInOutcomes.SIGNED_IN);
  });

  it("reads an outcome it does not know, or a message of any other shape, as unknown", () => {
    const onOutcome = vi.fn();
    listenForSignInOutcome(onOutcome);
    const stranger = new FakeBroadcastChannel("mergebrief.sign-in");

    announceSignInOutcome(undefined);
    stranger.postMessage({ outcome: "<script>" });
    stranger.postMessage("signed-in");

    expect(onOutcome.mock.calls).toEqual([[undefined], [undefined], [undefined]]);
  });

  it("hears nothing after the stop, and leaves no channel open", () => {
    const onOutcome = vi.fn();
    const stop = listenForSignInOutcome(onOutcome);

    stop();
    announceSignInOutcome(SignInOutcomes.CANCELLED);

    expect(onOutcome).not.toHaveBeenCalled();
    expect(FakeBroadcastChannel.open.size).toBe(0);
  });

  it("stays silent in a browser without the channel", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    const onOutcome = vi.fn();

    const stop = listenForSignInOutcome(onOutcome);
    announceSignInOutcome(SignInOutcomes.SIGNED_IN);
    stop();

    expect(onOutcome).not.toHaveBeenCalled();
  });
});
