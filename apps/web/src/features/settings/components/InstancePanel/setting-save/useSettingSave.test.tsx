// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { ApiErrorCodes, SignInOutcomes } from "contract";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { broadcast, FakeBroadcastChannel } from "@web/test/broadcast-channel";
import { SaveFlowKinds, SignInSetbacks, type SettingChange } from "./types";
import { useSettingSave } from "./useSettingSave";

const NOW = Date.parse("2026-12-10T04:00:00.000Z");
const MINUTE_MS = 60_000;
const SIGN_IN_CHANNEL = "mergebrief.sign-in";
const OPERATOR_ID = "4012345";

const fetchMock = vi.fn<typeof fetch>();
const openMock = vi.fn<typeof window.open>();

interface FakeWindow {
  closed: boolean;
  opener: unknown;
  readonly location: { replace: (href: string) => void };
  close: () => void;
}

function stubSignInWindow(): FakeWindow {
  const opened: FakeWindow = {
    closed: false,
    opener: window,
    location: { replace: vi.fn<(href: string) => void>() },
    close: () => {
      opened.closed = true;
    },
  };
  openMock.mockReturnValue(opened as unknown as Window);
  return opened;
}

function isoMinutesAgo(minutes: number): string {
  return new Date(NOW - minutes * MINUTE_MS).toISOString();
}

function stubSession(id: string, signedInMinutesAgo: number): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      Response.json({
        viewer: { id, login: "octocat", avatarUrl: "https://a/1" },
        operator: true,
        signedInAt: isoMinutesAgo(signedInMinutesAgo),
      }),
    ),
  );
}

export interface WrapperProps {
  children: ReactNode;
}

function renderSave(signedInMinutesAgo: number) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const viewer: ViewerState = {
    kind: ViewerStates.SIGNED_IN,
    id: OPERATOR_ID,
    login: "octocat",
    avatarUrl: "https://a/1",
    operator: true,
    signedInAt: isoMinutesAgo(signedInMinutesAgo),
  };
  client.setQueryData(buildViewerQueryOptions().queryKey, viewer);
  function Wrapper({ children }: WrapperProps) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  return renderHook(() => useSettingSave(), { wrapper: Wrapper });
}

interface ChangeProbe {
  readonly change: SettingChange<string>;
  readonly send: ReturnType<typeof vi.fn<() => Promise<string>>>;
  readonly saved: string[];
  readonly failures: unknown[];
}

function makeChange(): ChangeProbe {
  const saved: string[] = [];
  const failures: unknown[] = [];
  const send = vi.fn<() => Promise<string>>().mockResolvedValue("8");
  return {
    send,
    saved,
    failures,
    change: {
      summary: "Let cara sign in",
      send,
      onSaved: (revision) => saved.push(revision),
      onFailed: (error) => failures.push(error),
    },
  };
}

function postOutcome(outcome: string): void {
  broadcast(SIGN_IN_CHANNEL, { outcome });
}

async function settle(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

type SaveHook = ReturnType<typeof renderSave>;

/** A change held behind the dialog, with the sign-in window open. */
async function startWaiting(view: SaveHook, probe: ChangeProbe) {
  const opened = stubSignInWindow();
  act(() => {
    view.result.current.saver.submit(probe.change);
  });
  act(() => {
    view.result.current.continueWithGitHub();
  });
  await settle();
  return opened;
}

describe("useSettingSave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("BroadcastChannel", FakeBroadcastChannel);
    vi.stubGlobal("open", openMock);
  });

  afterEach(() => {
    FakeBroadcastChannel.open.clear();
    fetchMock.mockReset();
    openMock.mockReset();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("sends a change at once on a fresh sign-in", async () => {
    const view = renderSave(5);
    const probe = makeChange();

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    expect(view.result.current.saver.saving).toBe(true);
    await settle();

    expect(probe.saved).toEqual(["8"]);
    expect(view.result.current.saver.busy).toBe(false);
    expect(view.result.current.signInFlow).toBeUndefined();
  });

  it("asks for a sign-in first when this one is too old", () => {
    const view = renderSave(42);
    const probe = makeChange();

    act(() => {
      view.result.current.saver.submit(probe.change);
    });

    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.saver.busy).toBe(true);
    expect(view.result.current.signInFlow).toMatchObject({
      kind: SaveFlowKinds.ASKING,
      askedAtMs: NOW,
      madeBy: { id: OPERATOR_ID },
      change: { summary: "Let cara sign in" },
    });
  });

  it("opens the dialog when the server refuses the sign-in's age", async () => {
    const view = renderSave(5);
    const probe = makeChange();
    probe.send.mockRejectedValue(
      new ApiError(ApiErrorCodes.SIGN_IN_TOO_OLD, 403, "/x"),
    );

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    await settle();

    expect(probe.failures).toEqual([]);
    expect(view.result.current.signInFlow?.kind).toBe(SaveFlowKinds.ASKING);
  });

  it("hands any other failure to the change and goes idle", async () => {
    const view = renderSave(5);
    const probe = makeChange();
    const refusal = new ApiError(ApiErrorCodes.SETTING_LIST_FULL, 409, "/x");
    probe.send.mockRejectedValue(refusal);

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    await settle();

    expect(probe.failures).toEqual([refusal]);
    expect(view.result.current.saver.busy).toBe(false);
  });

  it("takes one change at a time", async () => {
    const view = renderSave(5);
    const first = makeChange();
    const second = makeChange();

    act(() => {
      view.result.current.saver.submit(first.change);
      view.result.current.saver.submit(second.change);
    });
    await settle();

    expect(first.send).toHaveBeenCalledTimes(1);
    expect(second.send).not.toHaveBeenCalled();
  });

  it("says so when the browser blocks the sign-in window", () => {
    const view = renderSave(42);
    openMock.mockReturnValue(null);

    act(() => {
      view.result.current.saver.submit(makeChange().change);
    });
    act(() => {
      view.result.current.continueWithGitHub();
    });

    expect(view.result.current.signInFlow?.kind).toBe(SaveFlowKinds.BLOCKED);
  });

  it("opens the sign-in with no link back to this page", async () => {
    const view = renderSave(42);

    const opened = await startWaiting(view, makeChange());

    expect(opened.opener).toBeNull();
    expect(opened.location.replace).toHaveBeenCalledWith(
      `${window.location.origin}/api/auth/github?window=separate`,
    );
    expect(view.result.current.signInFlow?.kind).toBe(SaveFlowKinds.WAITING);
  });

  it("saves once the same person is back on a fresh sign-in", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    const opened = await startWaiting(view, probe);
    stubSession(OPERATOR_ID, 0);

    act(() => {
      postOutcome(SignInOutcomes.SIGNED_IN);
    });
    await settle();

    expect(probe.saved).toEqual(["8"]);
    expect(opened.closed).toBe(true);
    expect(view.result.current.saver.busy).toBe(false);
  });

  it("saves nothing when a different person comes back", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    await startWaiting(view, probe);
    stubSession("999", 0);

    act(() => {
      postOutcome(SignInOutcomes.SIGNED_IN);
    });
    await settle();

    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.signInFlow).toMatchObject({
      kind: SaveFlowKinds.ASKING,
      setback: SignInSetbacks.DIFFERENT_PERSON,
    });
  });

  it("saves nothing when the session still shows the old sign-in", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    await startWaiting(view, probe);
    stubSession(OPERATOR_ID, 42);

    act(() => {
      postOutcome(SignInOutcomes.SIGNED_IN);
    });
    await settle();

    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.signInFlow).toMatchObject({
      setback: SignInSetbacks.FAILED,
    });
  });

  it("saves nothing when the session cannot be read", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    await startWaiting(view, probe);
    fetchMock.mockRejectedValue(new TypeError("network"));

    act(() => {
      postOutcome(SignInOutcomes.SIGNED_IN);
    });
    await settle();

    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.signInFlow).toMatchObject({
      setback: SignInSetbacks.UNCONFIRMED,
    });
  });

  it.each([
    [SignInOutcomes.CANCELLED, SignInSetbacks.CANCELLED],
    [SignInOutcomes.SIGN_IN_FAILED, SignInSetbacks.FAILED],
    [SignInOutcomes.GITHUB_UNAVAILABLE, SignInSetbacks.GITHUB_UNAVAILABLE],
    [SignInOutcomes.NOT_ALLOWED, SignInSetbacks.NOT_ALLOWED],
  ])("returns to asking when the sign-in ends %s", async (outcome, setback) => {
    const view = renderSave(42);
    const probe = makeChange();
    const opened = await startWaiting(view, probe);

    act(() => {
      postOutcome(outcome);
    });
    await settle();

    expect(probe.send).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(opened.closed).toBe(true);
    expect(view.result.current.signInFlow).toMatchObject({
      kind: SaveFlowKinds.ASKING,
      setback,
    });
  });

  it("says the window closed when it goes before a sign-in", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    const opened = await startWaiting(view, probe);
    stubSession(OPERATOR_ID, 42);

    opened.closed = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.signInFlow).toMatchObject({
      setback: SignInSetbacks.WINDOW_CLOSED,
    });
  });

  it("saves when the window closed on a sign-in the channel lost", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    const opened = await startWaiting(view, probe);
    stubSession(OPERATOR_ID, 0);

    opened.closed = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    expect(probe.saved).toEqual(["8"]);
  });

  it("keeps waiting when the page is looked at mid sign-in", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    await startWaiting(view, probe);
    stubSession(OPERATOR_ID, 42);

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await settle();

    expect(view.result.current.signInFlow?.kind).toBe(SaveFlowKinds.WAITING);
  });

  it("saves when the page is looked at after a lost sign-in", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    await startWaiting(view, probe);
    stubSession(OPERATOR_ID, 0);

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });
    await settle();

    expect(probe.saved).toEqual(["8"]);
  });

  it("gives up after ten minutes and closes the window", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    const opened = await startWaiting(view, probe);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * MINUTE_MS);
    });

    expect(opened.closed).toBe(true);
    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.signInFlow).toMatchObject({
      kind: SaveFlowKinds.ASKING,
      setback: SignInSetbacks.TIMED_OUT,
    });
  });

  it("drops the sign-in on cancel and sends nothing", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    const opened = await startWaiting(view, probe);
    stubSession(OPERATOR_ID, 0);

    act(() => {
      view.result.current.cancel();
    });
    act(() => {
      postOutcome(SignInOutcomes.SIGNED_IN);
    });
    await settle();

    expect(opened.closed).toBe(true);
    expect(probe.send).not.toHaveBeenCalled();
    expect(probe.failures).toEqual([]);
    expect(view.result.current.saver.busy).toBe(false);
  });

  it("closes the sign-in window when the page goes away", async () => {
    const view = renderSave(42);
    const opened = await startWaiting(view, makeChange());

    view.unmount();

    expect(opened.closed).toBe(true);
  });
});
