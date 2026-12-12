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
  type SaveFlow,
  type SettingChange,
  type SignInSetback,
  type WaitingFlow,
} from "./types";
import {
  askForSignIn,
  holdChange,
  isSignInFlow,
  isSignInTooOld,
  isSignInTooOldRefusal,
  judgeReturnedSignIn,
  reportBlockedWindow,
  resolveOutcomeSetback,
  startWaiting,
} from "./utils";

/**
 * The Instance panel's one save: a change goes out at once on a sign-in
 * from the last 15 minutes, and behind the sign-in dialog otherwise. The
 * sign-in happens in its own window while this page keeps the change, and
 * the save goes out only when the session read shows the same person on a
 * fresh sign-in. The server stays the judge: its refusal for age opens the
 * same dialog. A change the dialog holds is lost to a reload or a route
 * change, so it arms the page's leave warning until it is sent or dropped.
 */
export function useSettingSave() {
  const viewer = useViewerSignIn();
  const [flow, setFlow] = useState<SaveFlow>(IDLE_FLOW);
  // The flow as its last step left it: a click or a settle can run before the next render.
  const latestFlow = useRef<SaveFlow>(IDLE_FLOW);
  const signInWindow = useRef<SignInWindow | undefined>(undefined);
  const attempts = useRef(0);
  const sessionReads = useRef<Promise<void>>(Promise.resolve());
  useUnsavedComposerText(useId(), isSignInFlow(flow));

  function moveTo(next: SaveFlow): void {
    latestFlow.current = next;
    setFlow(next);
  }

  function closeSignInWindow(): void {
    signInWindow.current?.close();
    signInWindow.current = undefined;
  }

  async function runSave(change: HeldChange): Promise<void> {
    moveTo({ kind: SaveFlowKinds.SAVING, change });
    try {
      await change.run();
    } catch (error) {
      if (isSignInTooOldRefusal(error)) {
        moveTo(
          askForSignIn({
            change,
            madeBy: viewer.readCached(),
            nowMs: Date.now(),
          }),
        );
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
    const held = holdChange(change);
    const madeBy = viewer.readCached();

    const nowMs = Date.now();
    if (isSignInTooOld(madeBy?.signedInAtMs, nowMs)) {
      moveTo(askForSignIn({ change: held, madeBy, nowMs }));
      return;
    }
    void runSave(held);
  }

  /** Must run inside the click, or the browser blocks the window. */
  function continueWithGitHub(): void {
    const current = latestFlow.current;
    const offersSignIn =
      current.kind === SaveFlowKinds.ASKING ||
      current.kind === SaveFlowKinds.BLOCKED;
    if (!offersSignIn) {
      return;
    }
    const opened = openSignInWindow();
    if (opened === undefined) {
      moveTo(reportBlockedWindow(current));
      return;
    }

    signInWindow.current = opened;
    attempts.current += 1;
    moveTo(startWaiting(current, attempts.current));
  }

  /** Drops the sign-in; the change stays unsaved in its field. */
  function cancel(): void {
    if (!isSignInFlow(latestFlow.current)) {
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
      void runSave(waiting.change);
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
    continueWithGitHub,
    cancel,
  };
}
