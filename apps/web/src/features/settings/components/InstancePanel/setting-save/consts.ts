import {
  SIGN_IN_ROUND_TRIP_SECONDS,
  SignInOutcomes,
  type SignInOutcome,
} from "contract";
import type { TranslationKey } from "i18n";

import {
  PassphraseProblems,
  SaveFlowKinds,
  SignInSetbacks,
  type PassphraseProblem,
  type SaveFlow,
  type SignInSetback,
} from "./types";

export const IDLE_FLOW: SaveFlow = { kind: SaveFlowKinds.IDLE };

const MS_PER_SECOND = 1000;

/** How long the dialog waits on the sign-in window: as long as the server keeps a started sign-in alive. */
export const SIGN_IN_WAIT_MS = SIGN_IN_ROUND_TRIP_SECONDS * MS_PER_SECOND;

/** How often the page asks whether the sign-in window is gone. */
export const WINDOW_CLOSED_POLL_MS = 500;

export const MS_PER_MINUTE = 60_000;
export const MINUTES_PER_HOUR = 60;
export const HOURS_PER_DAY = 24;

/** The setback a sign-in's own ending names; an ending not listed is settled by reading the session. */
export const OUTCOME_SETBACKS: Readonly<
  Partial<Record<SignInOutcome, SignInSetback>>
> = {
  [SignInOutcomes.CANCELLED]: SignInSetbacks.CANCELLED,
  [SignInOutcomes.SIGN_IN_FAILED]: SignInSetbacks.FAILED,
  [SignInOutcomes.GITHUB_UNAVAILABLE]: SignInSetbacks.GITHUB_UNAVAILABLE,
  [SignInOutcomes.NOT_ALLOWED]: SignInSetbacks.NOT_ALLOWED,
};

export const SETBACK_COPY: Readonly<Record<SignInSetback, TranslationKey>> = {
  [SignInSetbacks.WINDOW_CLOSED]: "instance.signIn.setback.windowClosed",
  [SignInSetbacks.TIMED_OUT]: "instance.signIn.setback.timedOut",
  [SignInSetbacks.CANCELLED]: "instance.signIn.setback.cancelled",
  [SignInSetbacks.FAILED]: "instance.signIn.setback.failed",
  [SignInSetbacks.GITHUB_UNAVAILABLE]:
    "instance.signIn.setback.githubUnavailable",
  [SignInSetbacks.NOT_ALLOWED]: "instance.signIn.setback.notAllowed",
  [SignInSetbacks.DIFFERENT_PERSON]: "instance.signIn.setback.differentPerson",
  [SignInSetbacks.UNCONFIRMED]: "instance.signIn.setback.unconfirmed",
};

export const PASSPHRASE_PROBLEM_COPY: Readonly<
  Record<PassphraseProblem, TranslationKey>
> = {
  [PassphraseProblems.WRONG]: "instance.passphrase.wrong",
};
