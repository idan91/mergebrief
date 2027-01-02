import {
  ApiErrorCodes,
  SAVE_SIGN_IN_MAX_AGE_MS,
  type SignInOutcome,
} from "contract";
import { SaveEffects, type Mutable } from "types";

import { ApiError } from "@web/data/apiFetch";
import type { ViewerSignIn } from "@web/features/account";
import {
  HOURS_PER_DAY,
  MINUTES_PER_HOUR,
  MS_PER_MINUTE,
  OUTCOME_SETBACKS,
} from "./consts";
import {
  PassphraseProblems,
  SaveFlowKinds,
  SignInVerdicts,
  type AskingFlow,
  type BlockedFlow,
  type HeldChange,
  type HoldingFlow,
  type PassphraseFlow,
  type PassphraseProblem,
  type SaveFlow,
  type SettingChange,
  type SignInFlow,
  type SignInSetback,
  type SignInVerdict,
  type WaitingFlow,
} from "./types";

/** Whether the page asks for a sign-in before sending a save. An age it cannot tell is left to the server. */
export function isSignInTooOld(
  signedInAtMs: number | undefined,
  nowMs: number,
): boolean {
  if (signedInAtMs === undefined || Number.isNaN(signedInAtMs)) {
    return false;
  }
  const ageMs = nowMs - signedInAtMs;
  return ageMs > SAVE_SIGN_IN_MAX_AGE_MS;
}

/** The server's own refusal for age, which opens the same dialog. */
export function isSignInTooOldRefusal(error: unknown): boolean {
  return (
    error instanceof ApiError && error.code === ApiErrorCodes.SIGN_IN_TOO_OLD
  );
}

/**
 * What the session read after a sign-in came back says about saving as
 * `madeBy`. A sign-in newer than the one the change was held with is the
 * fresh one, whatever the browser's clock says; the server judges its age
 * on the save. Only a held sign-in with no time falls back on the clock.
 */
export function judgeReturnedSignIn(
  madeBy: ViewerSignIn | undefined,
  returned: ViewerSignIn | undefined,
  nowMs: number,
): SignInVerdict {
  const makerId = madeBy?.id;
  const returnedId = returned?.id;
  if (makerId === undefined || returnedId === undefined) {
    return SignInVerdicts.UNCONFIRMED;
  }
  if (makerId !== returnedId) {
    return SignInVerdicts.DIFFERENT_PERSON;
  }

  const returnedAtMs = returned?.signedInAtMs;
  if (returnedAtMs === undefined || Number.isNaN(returnedAtMs)) {
    return SignInVerdicts.STILL_OLD;
  }
  const heldAtMs = madeBy?.signedInAtMs;
  const heldKnown = heldAtMs !== undefined && !Number.isNaN(heldAtMs);
  const fresh = heldKnown
    ? returnedAtMs > heldAtMs
    : !isSignInTooOld(returnedAtMs, nowMs);
  return fresh ? SignInVerdicts.CONFIRMED : SignInVerdicts.STILL_OLD;
}

/** Why an ended sign-in leaves the change unsaved; none when only the session read can tell. */
export function resolveOutcomeSetback(
  outcome: SignInOutcome | undefined,
): SignInSetback | undefined {
  if (outcome === undefined) {
    return undefined;
  }
  return OUTCOME_SETBACKS[outcome];
}

/** `42 minutes ago`, in the largest whole unit, in the viewer's locale. The server wrote the time and the browser reads the clock, so a time ahead of now reads as now. */
export function formatSignInAge(
  signedInAtMs: number,
  nowMs: number,
  locale: string,
): string {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  const ageMs = Math.max(0, nowMs - signedInAtMs);
  const minutes = Math.floor(ageMs / MS_PER_MINUTE);
  if (minutes < MINUTES_PER_HOUR) {
    return relative.format(-minutes, "minute");
  }
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  if (hours < HOURS_PER_DAY) {
    return relative.format(-hours, "hour");
  }
  const days = Math.floor(hours / HOURS_PER_DAY);
  return relative.format(-days, "day");
}

/** Nothing typed, or only spaces: the server never sets such a passphrase, so it is never sent. */
export function isBlankPassphrase(passphrase: string | undefined): boolean {
  return passphrase === undefined || passphrase.trim() === "";
}

/** `instanceHasPassphrase` absent from the read counts as off; the server's own refusal corrects it. */
export function holdChange<Answer>(
  change: SettingChange<Answer>,
  instanceHasPassphrase: boolean,
  flowGuardId: string,
): HeldChange {
  const loosening = change.effect === SaveEffects.LOOSENING;
  const { guardId } = change;
  return {
    summary: change.summary,
    readBack: change.readBack,
    needsPassphrase: loosening && instanceHasPassphrase,
    run: (passphrase) => change.send(passphrase).then(change.onSaved),
    onFailed: change.onFailed,
    opener: change.opener,
    guardIds: guardId === undefined ? [flowGuardId] : [flowGuardId, guardId],
  };
}

export interface SignInAsk {
  readonly change: HeldChange;
  readonly madeBy: ViewerSignIn | undefined;
  readonly nowMs: number;
  readonly setback?: SignInSetback | undefined;
}

export function askForSignIn({
  change,
  madeBy,
  nowMs,
  setback,
}: SignInAsk): AskingFlow {
  const asking: Mutable<AskingFlow> = {
    kind: SaveFlowKinds.ASKING,
    change,
    madeBy,
    askedAtMs: nowMs,
  };
  if (setback !== undefined) {
    asking.setback = setback;
  }
  return asking;
}

/** `passphrase` is kept only where the change needs it. */
export function startWaiting(
  flow: SignInFlow,
  attempt: number,
  passphrase: string | undefined,
): WaitingFlow {
  const waiting: Mutable<WaitingFlow> = {
    kind: SaveFlowKinds.WAITING,
    change: flow.change,
    madeBy: flow.madeBy,
    askedAtMs: flow.askedAtMs,
    attempt,
  };
  if (flow.change.needsPassphrase && passphrase !== undefined) {
    waiting.passphrase = passphrase;
  }
  return waiting;
}

export function reportBlockedWindow(flow: SignInFlow): BlockedFlow {
  return {
    kind: SaveFlowKinds.BLOCKED,
    change: flow.change,
    madeBy: flow.madeBy,
    askedAtMs: flow.askedAtMs,
  };
}

export interface PassphraseAsk {
  readonly change: HeldChange;
  readonly madeBy: ViewerSignIn | undefined;
  readonly problem?: PassphraseProblem | undefined;
}

export function askForPassphrase({
  change,
  madeBy,
  problem,
}: PassphraseAsk): PassphraseFlow {
  const asking: Mutable<PassphraseFlow> = {
    kind: SaveFlowKinds.PASSPHRASE,
    change,
    madeBy,
  };
  if (problem !== undefined) {
    asking.problem = problem;
  }
  return asking;
}

export interface RefusedSave {
  readonly error: unknown;
  readonly change: HeldChange;
  readonly madeBy: ViewerSignIn | undefined;
  readonly nowMs: number;
}

/**
 * The dialog a refused save goes back to, still holding its change: a sign-in
 * too old asks for one again, a passphrase missing or wrong asks for it. Any
 * other failure, the passphrase lock included, resumes nothing.
 */
export function resumeRefusedSave({
  error,
  change,
  madeBy,
  nowMs,
}: RefusedSave): HoldingFlow | undefined {
  if (isSignInTooOldRefusal(error)) {
    return askForSignIn({ change, madeBy, nowMs });
  }
  if (!(error instanceof ApiError)) {
    return undefined;
  }
  const needing = { ...change, needsPassphrase: true };
  if (error.code === ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED) {
    return askForPassphrase({ change: needing, madeBy });
  }
  if (error.code === ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG) {
    const problem = PassphraseProblems.WRONG;
    return askForPassphrase({ change: needing, madeBy, problem });
  }
  return undefined;
}

/** Whether the sign-in dialog shows this step. */
export function isSignInFlow(flow: SaveFlow): flow is SignInFlow {
  return (
    flow.kind === SaveFlowKinds.ASKING ||
    flow.kind === SaveFlowKinds.WAITING ||
    flow.kind === SaveFlowKinds.BLOCKED
  );
}

/** Whether a dialog holds an unsaved change at this step. */
export function isHoldingChange(flow: SaveFlow): flow is HoldingFlow {
  return isSignInFlow(flow) || flow.kind === SaveFlowKinds.PASSPHRASE;
}
