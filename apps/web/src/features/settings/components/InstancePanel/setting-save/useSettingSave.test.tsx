// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { ApiErrorCodes, SignInOutcomes } from "contract";
import type { ReactNode } from "react";
import { SaveEffects, type SaveEffect } from "types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, type ApiErrorCode } from "@web/data/apiFetch";
import { buildViewerQueryOptions } from "@web/features/account/queries";
import { ViewerStates, type ViewerState } from "@web/features/account/types";
import { hasUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { broadcast, FakeBroadcastChannel } from "@web/test/broadcast-channel";
import {
  PassphraseProblems,
  SaveFlowKinds,
  SignInSetbacks,
  type SettingChange,
} from "./types";
import { useSettingSave } from "./useSettingSave";

const NOW = Date.parse("2026-12-10T04:00:00.000Z");
const MINUTE_MS = 60_000;
const SIGN_IN_CHANNEL = "mergebrief.sign-in";
const OPERATOR_ID = "4012345";
const PASSPHRASE = "correct horse";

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

function renderSave(signedInMinutesAgo: number, passphraseOn = false) {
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
  return renderHook(() => useSettingSave(passphraseOn), { wrapper: Wrapper });
}

type Send = (passphrase: string | undefined) => Promise<string>;

interface ChangeProbe {
  readonly change: SettingChange<string>;
  readonly send: ReturnType<typeof vi.fn<Send>>;
  readonly saved: string[];
  readonly failures: unknown[];
}

function makeChange(effect: SaveEffect = SaveEffects.LOOSENING): ChangeProbe {
  const saved: string[] = [];
  const failures: unknown[] = [];
  const send = vi.fn<Send>().mockResolvedValue("8");
  return {
    send,
    saved,
    failures,
    change: {
      summary: "Let cara sign in",
      effect,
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

function refuseWith(probe: ChangeProbe, code: ApiErrorCode, status: number) {
  const refusal = new ApiError(code, status, "/x");
  probe.send.mockRejectedValueOnce(refusal);
  return refusal;
}

/** A change held behind the dialog, with the sign-in window open. */
async function startWaiting(
  view: SaveHook,
  probe: ChangeProbe,
  passphrase?: string,
) {
  const opened = stubSignInWindow();
  act(() => {
    view.result.current.saver.submit(probe.change);
  });
  act(() => {
    view.result.current.continueWithGitHub(passphrase);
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

  it("saves on a sign-in newer than the held one, whatever the clock says", async () => {
    const view = renderSave(42);
    const probe = makeChange();
    await startWaiting(view, probe);
    // A browser clock 20 minutes ahead of the server's dates the new sign-in 20 minutes back.
    stubSession(OPERATOR_ID, 20);

    act(() => {
      postOutcome(SignInOutcomes.SIGNED_IN);
    });
    await settle();

    expect(probe.saved).toEqual(["8"]);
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

  it("sends a change with no passphrase when none is needed", async () => {
    const view = renderSave(5);
    const probe = makeChange();

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    await settle();

    expect(probe.send).toHaveBeenCalledWith(undefined);
  });

  it("closes the sign-in window when the page goes away", async () => {
    const view = renderSave(42);
    const opened = await startWaiting(view, makeChange());

    view.unmount();

    expect(opened.closed).toBe(true);
  });
});

describe("useSettingSave with a host passphrase", () => {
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

  it("asks for the passphrase alone on a fresh sign-in", () => {
    const view = renderSave(5, true);
    const probe = makeChange();

    act(() => {
      view.result.current.saver.submit(probe.change);
    });

    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.saver.busy).toBe(true);
    expect(view.result.current.signInFlow).toBeUndefined();
    expect(view.result.current.passphraseFlow).toMatchObject({
      kind: SaveFlowKinds.PASSPHRASE,
      madeBy: { id: OPERATOR_ID },
      change: { summary: "Let cara sign in", needsPassphrase: true },
    });
    expect(view.result.current.passphraseFlow?.problem).toBeUndefined();
  });

  it("sends the typed passphrase with the save", async () => {
    const view = renderSave(5, true);
    const probe = makeChange();

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    act(() => {
      view.result.current.submitPassphrase(PASSPHRASE);
    });
    expect(view.result.current.passphraseFlow).toBeUndefined();
    expect(view.result.current.saver.saving).toBe(true);
    await settle();

    expect(probe.send).toHaveBeenCalledWith(PASSPHRASE);
    expect(probe.saved).toEqual(["8"]);
    expect(view.result.current.saver.busy).toBe(false);
  });

  it("sends nothing for an empty passphrase", () => {
    const view = renderSave(5, true);
    const probe = makeChange();

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    act(() => {
      view.result.current.submitPassphrase("  ");
    });

    expect(probe.send).not.toHaveBeenCalled();
    expect(view.result.current.passphraseFlow?.kind).toBe(
      SaveFlowKinds.PASSPHRASE,
    );
  });

  it("never asks a tightening change for the passphrase", async () => {
    const view = renderSave(5, true);
    const probe = makeChange(SaveEffects.TIGHTENING);

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    await settle();

    expect(view.result.current.passphraseFlow).toBeUndefined();
    expect(probe.send).toHaveBeenCalledWith(undefined);
    expect(probe.saved).toEqual(["8"]);
  });

  it("puts the field in the sign-in dialog on an old sign-in", () => {
    const view = renderSave(42, true);

    act(() => {
      view.result.current.saver.submit(makeChange().change);
    });

    expect(view.result.current.passphraseFlow).toBeUndefined();
    expect(view.result.current.signInFlow).toMatchObject({
      kind: SaveFlowKinds.ASKING,
      change: { needsPassphrase: true },
    });
  });

  it("leaves the field out of the sign-in dialog for a tightening change", () => {
    const view = renderSave(42, true);

    act(() => {
      view.result.current.saver.submit(
        makeChange(SaveEffects.TIGHTENING).change,
      );
    });

    expect(view.result.current.signInFlow?.change.needsPassphrase).toBe(false);
  });

  it("sends the passphrase typed before the sign-in once it is confirmed", async () => {
    const view = renderSave(42, true);
    const probe = makeChange();
    await startWaiting(view, probe, PASSPHRASE);
    stubSession(OPERATOR_ID, 0);

    act(() => {
      postOutcome(SignInOutcomes.SIGNED_IN);
    });
    await settle();

    expect(probe.send).toHaveBeenCalledWith(PASSPHRASE);
    expect(probe.saved).toEqual(["8"]);
  });

  it("opens no window when the passphrase it needs is empty", () => {
    const view = renderSave(42, true);
    stubSignInWindow();

    act(() => {
      view.result.current.saver.submit(makeChange().change);
    });
    act(() => {
      view.result.current.continueWithGitHub("");
    });

    expect(openMock).not.toHaveBeenCalled();
    expect(view.result.current.signInFlow?.kind).toBe(SaveFlowKinds.ASKING);
  });

  it("drops the typed passphrase when the sign-in comes back", async () => {
    const view = renderSave(42, true);
    await startWaiting(view, makeChange(), PASSPHRASE);

    act(() => {
      postOutcome(SignInOutcomes.CANCELLED);
    });
    await settle();

    expect(view.result.current.signInFlow).toEqual(
      expect.not.objectContaining({ passphrase: expect.anything() }),
    );
  });

  it("asks for the passphrase when the server says it is needed", async () => {
    const view = renderSave(5);
    const probe = makeChange();
    refuseWith(probe, ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED, 403);

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    await settle();

    expect(probe.failures).toEqual([]);
    expect(view.result.current.passphraseFlow).toMatchObject({
      kind: SaveFlowKinds.PASSPHRASE,
      change: { needsPassphrase: true },
    });
    expect(view.result.current.passphraseFlow?.problem).toBeUndefined();
  });

  it("asks up front once the server said the passphrase is on", async () => {
    const view = renderSave(5);
    const first = makeChange();
    refuseWith(first, ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED, 403);
    act(() => {
      view.result.current.saver.submit(first.change);
    });
    await settle();
    act(() => {
      view.result.current.submitPassphrase(PASSPHRASE);
    });
    await settle();

    const second = makeChange();
    act(() => {
      view.result.current.saver.submit(second.change);
    });

    expect(second.send).not.toHaveBeenCalled();
    expect(view.result.current.passphraseFlow?.kind).toBe(
      SaveFlowKinds.PASSPHRASE,
    );
  });

  it("asks again on a wrong passphrase with no new sign-in", async () => {
    const view = renderSave(5, true);
    const probe = makeChange();
    refuseWith(probe, ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG, 403);

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    act(() => {
      view.result.current.submitPassphrase("wrong");
    });
    await settle();

    expect(openMock).not.toHaveBeenCalled();
    expect(probe.failures).toEqual([]);
    expect(view.result.current.signInFlow).toBeUndefined();
    expect(view.result.current.passphraseFlow).toMatchObject({
      kind: SaveFlowKinds.PASSPHRASE,
      problem: PassphraseProblems.WRONG,
    });
  });

  it("asks for a sign-in, field and all, when the server refuses its age", async () => {
    const view = renderSave(5, true);
    const probe = makeChange();
    refuseWith(probe, ApiErrorCodes.SIGN_IN_TOO_OLD, 403);

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    act(() => {
      view.result.current.submitPassphrase(PASSPHRASE);
    });
    await settle();

    expect(view.result.current.signInFlow).toMatchObject({
      kind: SaveFlowKinds.ASKING,
      change: { needsPassphrase: true },
    });
  });

  it("hands the locked answer to the change and goes idle", async () => {
    const view = renderSave(5, true);
    const probe = makeChange();
    const locked = refuseWith(
      probe,
      ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED,
      429,
    );

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    act(() => {
      view.result.current.submitPassphrase(PASSPHRASE);
    });
    await settle();

    expect(probe.failures).toEqual([locked]);
    expect(view.result.current.saver.busy).toBe(false);
    expect(view.result.current.passphraseFlow).toBeUndefined();
  });

  it("drops the change on cancel and calls neither outcome", () => {
    const view = renderSave(5, true);
    const probe = makeChange();

    act(() => {
      view.result.current.saver.submit(probe.change);
    });
    act(() => {
      view.result.current.cancel();
    });

    expect(probe.send).not.toHaveBeenCalled();
    expect(probe.saved).toEqual([]);
    expect(probe.failures).toEqual([]);
    expect(view.result.current.saver.busy).toBe(false);
    expect(view.result.current.passphraseFlow).toBeUndefined();
  });

  it("arms the leave warning while it asks for the passphrase", () => {
    const view = renderSave(5, true);

    act(() => {
      view.result.current.saver.submit(makeChange().change);
    });
    expect(hasUnsavedComposerText()).toBe(true);

    act(() => {
      view.result.current.cancel();
    });
    expect(hasUnsavedComposerText()).toBe(false);
  });
});
