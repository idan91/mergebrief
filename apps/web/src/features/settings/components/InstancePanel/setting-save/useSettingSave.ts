import type { SignInOutcome } from "contract";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";

import {
  listenForSignInOutcome,
  openSignInWindow,
  type SignInWindow,
} from "@web/data/sign-in-window";
import { useViewerSignIn } from "@web/features/account";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { IDLE_FLOW, SIGN_IN_WAIT_MS, WINDOW_CLOSED_POLL_MS } from "./consts";
import {
  SaveFlowKinds,
  SignInSetbacks,
  SignInVerdicts,
  type HeldChange,
  type PassphraseFlow,
  type SaveFlow,
  type SettingChange,
  type SignInFlow,
  type SettingSaver,
  type SignInSetback,
  type WaitingFlow,
} from "./types";
import {
  askForPassphrase,
  askForSignIn,
  holdChange,
  isBlankPassphrase,
  isHoldingChange,
  isSignInFlow,
  isSignInTooOld,
  judgeReturnedSignIn,
  reportBlockedWindow,
  resolveOutcomeSetback,
  resumeRefusedSave,
  startWaiting,
} from "./utils";

export interface SettingSaveState {
  readonly saver: SettingSaver;
  readonly signInFlow: SignInFlow | undefined;
  readonly passphraseFlow: PassphraseFlow | undefined;
  readonly continueWithGitHub: (passphrase?: string) => void;
  readonly submitPassphrase: (passphrase: string) => void;
  readonly cancel: () => void;
}

/**
 * The Instance panel's one save: a change goes out at once on a sign-in
 * from the last 15 minutes, and behind a dialog otherwise. The sign-in
 * happens in its own window, and the save goes out once the session read
 * shows the same person freshly signed in. A loosening change on an
 * instance with a host passphrase needs it too. The server stays the judge:
 * its refusal for age, or for a missing or wrong passphrase, opens a dialog
 * again. A held change arms the page's leave warning until sent or dropped.
 */
export function useSettingSave(
  instanceHasPassphrase: boolean,
): SettingSaveState {
  const viewer = useViewerSignIn();
  const [flow, setFlow] = useState<SaveFlow>(IDLE_FLOW);
  // The flow as its last step left it: a click or a settle can run before the next render.
  const latestFlow = useRef<SaveFlow>(IDLE_FLOW);
  const signInWindow = useRef<SignInWindow | undefined>(undefined);
  const attempts = useRef(0);
  const sessionReads = useRef<Promise<void>>(Promise.resolve());
  // The config read can lag a passphrase set since; once the server asks, later loosening changes ask up front.
  const serverAskedForPassphrase = useRef(false);
  const guardId = useId();
  useUnsavedComposerText(guardId, isHoldingChange(flow));

  function moveTo(next: SaveFlow): void {
    latestFlow.current = next;
    setFlow(next);
  }

  function closeSignInWindow(): void {
    signInWindow.current?.close();
    signInWindow.current = undefined;
  }

  async function runSave(
    change: HeldChange,
    passphrase: string | undefined,
  ): Promise<void> {
    moveTo({ kind: SaveFlowKinds.SAVING, change });
    try {
      await change.run(passphrase);
    } catch (error) {
      const madeBy = viewer.readCached();
      const nowMs = Date.now();
      const resumed = resumeRefusedSave({ error, change, madeBy, nowMs });
      if (resumed !== undefined) {
        if (resumed.change.needsPassphrase) {
          serverAskedForPassphrase.current = true;
        }
        moveTo(resumed);
        return;
      }
      moveTo(IDLE_FLOW);
      change.onFailed(error);
      return;
    }
    moveTo(IDLE_FLOW);
  }

  function submit<Answer>(change: SettingChange<Answer>): void {
    if (latestFlow.current.kind !== SaveFlowKinds.IDLE) {
      return;
    }
    const hasPassphrase =
      instanceHasPassphrase || serverAskedForPassphrase.current;
    const held = holdChange(change, hasPassphrase, guardId);
    const madeBy = viewer.readCached();

    const nowMs = Date.now();
    if (isSignInTooOld(madeBy?.signedInAtMs, nowMs)) {
      moveTo(askForSignIn({ change: held, madeBy, nowMs }));
      return;
    }
    if (held.needsPassphrase) {
      moveTo(askForPassphrase({ change: held, madeBy }));
      return;
    }
    void runSave(held, undefined);
  }

  /**
   * Must run inside the click, or the browser blocks the window. A change
   * that needs the passphrase opens no window without one.
   */
  function continueWithGitHub(passphrase?: string): void {
    const current = latestFlow.current;
    const offersSignIn =
      current.kind === SaveFlowKinds.ASKING ||
      current.kind === SaveFlowKinds.BLOCKED;
    if (!offersSignIn) {
      return;
    }
    const missingPassphrase =
      current.change.needsPassphrase && isBlankPassphrase(passphrase);
    if (missingPassphrase) {
      return;
    }
    const opened = openSignInWindow();
    if (opened === undefined) {
      moveTo(reportBlockedWindow(current));
      return;
    }

    signInWindow.current = opened;
    attempts.current += 1;
    moveTo(startWaiting(current, attempts.current, passphrase));
  }

  /** Sends the change the passphrase dialog holds, with what was typed. */
  function submitPassphrase(passphrase: string): void {
    const current = latestFlow.current;
    if (current.kind !== SaveFlowKinds.PASSPHRASE) {
      return;
    }
    if (isBlankPassphrase(passphrase)) {
      return;
    }
    void runSave(current.change, passphrase);
  }

  /** Drops the change a dialog holds; it stays unsaved in its field. */
  function cancel(): void {
    if (!isHoldingChange(latestFlow.current)) {
      return;
    }
    closeSignInWindow();
    moveTo(IDLE_FLOW);
  }

  function readWaiting(attempt: number): WaitingFlow | undefined {
    const current = latestFlow.current;
    const stillWaiting =
      current.kind === SaveFlowKinds.WAITING && current.attempt === attempt;
    return stillWaiting ? current : undefined;
  }

  function returnToAsking(waiting: WaitingFlow, setback: SignInSetback): void {
    closeSignInWindow();
    moveTo(
      askForSignIn({
        change: waiting.change,
        madeBy: waiting.madeBy,
        nowMs: Date.now(),
        setback,
      }),
    );
  }

  /** `staleSetback` absent is a look that keeps waiting unless the sign-in is through. */
  async function settleFromSession(
    attempt: number,
    staleSetback: SignInSetback | undefined,
  ): Promise<void> {
    if (readWaiting(attempt) === undefined) {
      return;
    }
    const returned = await viewer.readFresh();
    const waiting = readWaiting(attempt);
    if (waiting === undefined) {
      return;
    }

    const verdict = judgeReturnedSignIn(waiting.madeBy, returned, Date.now());
    if (verdict === SignInVerdicts.CONFIRMED) {
      closeSignInWindow();
      void runSave(waiting.change, waiting.passphrase);
      return;
    }
    if (verdict === SignInVerdicts.DIFFERENT_PERSON) {
      returnToAsking(waiting, SignInSetbacks.DIFFERENT_PERSON);
      return;
    }
    if (staleSetback === undefined) {
      return;
    }
    const unconfirmed = verdict === SignInVerdicts.UNCONFIRMED;
    returnToAsking(
      waiting,
      unconfirmed ? SignInSetbacks.UNCONFIRMED : staleSetback,
    );
  }

  /** One session read at a time, in the order asked, so a later prompt never loses to an earlier read. */
  function readSession(attempt: number, staleSetback?: SignInSetback): void {
    sessionReads.current = sessionReads.current.then(() =>
      settleFromSession(attempt, staleSetback),
    );
  }

  const onSignInOutcome = useEffectEvent(
    (attempt: number, outcome: SignInOutcome | undefined) => {
      const waiting = readWaiting(attempt);
      if (waiting === undefined) {
        return;
      }
      const setback = resolveOutcomeSetback(outcome);
      if (setback !== undefined) {
        returnToAsking(waiting, setback);
        return;
      }
      readSession(attempt, SignInSetbacks.FAILED);
    },
  );
  const onWindowClosed = useEffectEvent((attempt: number) => {
    readSession(attempt, SignInSetbacks.WINDOW_CLOSED);
  });
  const onPageFocus = useEffectEvent((attempt: number) => {
    readSession(attempt);
  });
  const onWaitTimeout = useEffectEvent((attempt: number) => {
    const waiting = readWaiting(attempt);
    if (waiting !== undefined) {
      returnToAsking(waiting, SignInSetbacks.TIMED_OUT);
    }
  });

  const waitingAttempt =
    flow.kind === SaveFlowKinds.WAITING ? flow.attempt : undefined;
  // The channel is the prompt; a closed window and a refocused page cover a browser that drops it.
  useEffect(() => {
    if (waitingAttempt === undefined) {
      return undefined;
    }
    const attempt = waitingAttempt;
    const stopListening = listenForSignInOutcome((outcome) => {
      onSignInOutcome(attempt, outcome);
    });
    const closedPoll = window.setInterval(() => {
      if (signInWindow.current?.isClosed() === true) {
        window.clearInterval(closedPoll);
        onWindowClosed(attempt);
      }
    }, WINDOW_CLOSED_POLL_MS);
    const waitTimer = window.setTimeout(() => {
      onWaitTimeout(attempt);
    }, SIGN_IN_WAIT_MS);
    function handleFocus(): void {
      onPageFocus(attempt);
    }
    window.addEventListener("focus", handleFocus);

    return () => {
      stopListening();
      window.clearInterval(closedPoll);
      window.clearTimeout(waitTimer);
      window.removeEventListener("focus", handleFocus);
    };
  }, [waitingAttempt]);

  // A page that goes away cannot send the save, so its sign-in window goes with it.
  useEffect(
    () => () => {
      signInWindow.current?.close();
    },
    [],
  );

  return {
    saver: {
      busy: flow.kind !== SaveFlowKinds.IDLE,
      saving: flow.kind === SaveFlowKinds.SAVING,
      submit,
    },
    signInFlow: isSignInFlow(flow) ? flow : undefined,
    passphraseFlow: flow.kind === SaveFlowKinds.PASSPHRASE ? flow : undefined,
    continueWithGitHub,
    submitPassphrase,
    cancel,
  };
}
