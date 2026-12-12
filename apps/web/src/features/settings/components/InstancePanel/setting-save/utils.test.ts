import { SignInOutcomes } from "contract";
import { describe, expect, it } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import {
  SaveFlowKinds,
  SignInSetbacks,
  SignInVerdicts,
  type HeldChange,
} from "./types";
import {
  askForSignIn,
  formatSignInAge,
  holdChange,
  isSignInFlow,
  isSignInTooOld,
  isSignInTooOldRefusal,
  judgeReturnedSignIn,
  reportBlockedWindow,
  resolveOutcomeSetback,
  startWaiting,
} from "./utils";

const MINUTE_MS = 60_000;
const NOW = Date.parse("2026-12-10T04:00:00.000Z");

const CHANGE: HeldChange = {
  summary: "Let cara sign in",
  run: () => Promise.resolve(),
  onFailed: () => {},
  opener: undefined,
};
const OPERATOR = { id: "4012345", signedInAtMs: NOW - 40 * MINUTE_MS };

describe("isSignInTooOld", () => {
  it("lets a sign-in from the last 15 minutes save", () => {
    expect(isSignInTooOld(NOW - 14 * MINUTE_MS, NOW)).toBe(false);
    expect(isSignInTooOld(NOW - 15 * MINUTE_MS, NOW)).toBe(false);
  });

  it("holds a sign-in older than 15 minutes", () => {
    expect(isSignInTooOld(NOW - 15 * MINUTE_MS - 1, NOW)).toBe(true);
  });

  it("leaves a sign-in of unknown age to the server", () => {
    expect(isSignInTooOld(undefined, NOW)).toBe(false);
    expect(isSignInTooOld(Number.NaN, NOW)).toBe(false);
  });
});

describe("isSignInTooOldRefusal", () => {
  it("knows the server's refusal for age from any other failure", () => {
    const tooOld = new ApiError("sign-in-too-old", 403, "/api/x");
    const stale = new ApiError("setting-changed-since-read", 409, "/api/x");

    expect(isSignInTooOldRefusal(tooOld)).toBe(true);
    expect(isSignInTooOldRefusal(stale)).toBe(false);
    expect(isSignInTooOldRefusal(new TypeError("network"))).toBe(false);
  });
});

describe("judgeReturnedSignIn", () => {
  const fresh = { id: "4012345", signedInAtMs: NOW - MINUTE_MS };

  it("confirms the same person on a fresh sign-in", () => {
    expect(judgeReturnedSignIn(OPERATOR, fresh, NOW)).toBe(
      SignInVerdicts.CONFIRMED,
    );
  });

  it("refuses a sign-in that came back as someone else", () => {
    const other = { id: "777", signedInAtMs: NOW - MINUTE_MS };

    expect(judgeReturnedSignIn(OPERATOR, other, NOW)).toBe(
      SignInVerdicts.DIFFERENT_PERSON,
    );
  });

  it("sees the same person still on the old sign-in", () => {
    expect(judgeReturnedSignIn(OPERATOR, OPERATOR, NOW)).toBe(
      SignInVerdicts.STILL_OLD,
    );
    expect(judgeReturnedSignIn(OPERATOR, { id: "4012345" }, NOW)).toBe(
      SignInVerdicts.STILL_OLD,
    );
  });

  it("confirms nobody when either reading does not say who it is", () => {
    expect(judgeReturnedSignIn(OPERATOR, undefined, NOW)).toBe(
      SignInVerdicts.UNCONFIRMED,
    );
    expect(judgeReturnedSignIn(undefined, fresh, NOW)).toBe(
      SignInVerdicts.UNCONFIRMED,
    );
    expect(
      judgeReturnedSignIn(OPERATOR, { signedInAtMs: NOW - MINUTE_MS }, NOW),
    ).toBe(SignInVerdicts.UNCONFIRMED);
    expect(judgeReturnedSignIn({ signedInAtMs: NOW }, fresh, NOW)).toBe(
      SignInVerdicts.UNCONFIRMED,
    );
  });
});

describe("resolveOutcomeSetback", () => {
  it("sends a finished or unknown outcome on to the session read", () => {
    expect(resolveOutcomeSetback(SignInOutcomes.SIGNED_IN)).toBeUndefined();
    expect(resolveOutcomeSetback(undefined)).toBeUndefined();
  });

  it("names why each failed sign-in left the change unsaved", () => {
    expect(resolveOutcomeSetback(SignInOutcomes.CANCELLED)).toBe(
      SignInSetbacks.CANCELLED,
    );
    expect(resolveOutcomeSetback(SignInOutcomes.SIGN_IN_FAILED)).toBe(
      SignInSetbacks.FAILED,
    );
    expect(resolveOutcomeSetback(SignInOutcomes.GITHUB_UNAVAILABLE)).toBe(
      SignInSetbacks.GITHUB_UNAVAILABLE,
    );
    expect(resolveOutcomeSetback(SignInOutcomes.NOT_ALLOWED)).toBe(
      SignInSetbacks.NOT_ALLOWED,
    );
  });
});

describe("formatSignInAge", () => {
  it("says the age in the largest whole unit", () => {
    expect(formatSignInAge(NOW - 42 * MINUTE_MS, NOW, "en")).toBe(
      "42 minutes ago",
    );
    expect(formatSignInAge(NOW - 150 * MINUTE_MS, NOW, "en")).toBe(
      "2 hours ago",
    );
    expect(formatSignInAge(NOW - 72 * 60 * MINUTE_MS, NOW, "en")).toBe(
      "3 days ago",
    );
  });
});

describe("the save flow's steps", () => {
  it("holds a change with its answer's type folded away", async () => {
    const saved: string[] = [];
    const held = holdChange({
      summary: "Remove cara",
      send: () => Promise.resolve("9"),
      onSaved: (revision) => saved.push(revision),
      onFailed: () => {},
    });

    await held.run();

    expect(held.summary).toBe("Remove cara");
    expect(saved).toEqual(["9"]);
  });

  it("asks for a sign-in, with the reason when it is back from a failed try", () => {
    const ask = { change: CHANGE, madeBy: OPERATOR, nowMs: 5000 };
    const asking = askForSignIn(ask);
    const again = askForSignIn({ ...ask, setback: SignInSetbacks.TIMED_OUT });

    expect(asking).toEqual({
      kind: SaveFlowKinds.ASKING,
      change: CHANGE,
      madeBy: OPERATOR,
      askedAtMs: 5000,
    });
    expect(again).toMatchObject({ setback: SignInSetbacks.TIMED_OUT });
  });

  it("waits on a numbered try or reports a blocked window", () => {
    const asking = askForSignIn({
      change: CHANGE,
      madeBy: OPERATOR,
      nowMs: 5000,
      setback: SignInSetbacks.CANCELLED,
    });

    expect(startWaiting(asking, 2)).toEqual({
      kind: SaveFlowKinds.WAITING,
      change: CHANGE,
      madeBy: OPERATOR,
      askedAtMs: 5000,
      attempt: 2,
    });
    expect(reportBlockedWindow(asking)).toEqual({
      kind: SaveFlowKinds.BLOCKED,
      change: CHANGE,
      madeBy: OPERATOR,
      askedAtMs: 5000,
    });
  });

  it("knows the steps the sign-in dialog shows", () => {
    const asking = askForSignIn({
      change: CHANGE,
      madeBy: OPERATOR,
      nowMs: 5000,
    });

    expect(isSignInFlow(asking)).toBe(true);
    expect(isSignInFlow(startWaiting(asking, 1))).toBe(true);
    expect(isSignInFlow({ kind: SaveFlowKinds.IDLE })).toBe(false);
    expect(isSignInFlow({ kind: SaveFlowKinds.SAVING, change: CHANGE })).toBe(
      false,
    );
  });
});
