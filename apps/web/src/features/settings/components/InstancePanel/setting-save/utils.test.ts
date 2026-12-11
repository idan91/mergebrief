import { ApiErrorCodes, SignInOutcomes } from "contract";
import { SaveEffects } from "types";
import { describe, expect, it } from "vitest";

import { ApiError } from "@web/data/apiFetch";
import {
  PassphraseProblems,
  SaveFlowKinds,
  SignInSetbacks,
  SignInVerdicts,
  type HeldChange,
} from "./types";
import {
  askForPassphrase,
  askForSignIn,
  formatSignInAge,
  holdChange,
  isBlankPassphrase,
  isHoldingChange,
  isSignInFlow,
  isSignInTooOld,
  isSignInTooOldRefusal,
  judgeReturnedSignIn,
  reportBlockedWindow,
  resolveOutcomeSetback,
  resumeRefusedSave,
  startWaiting,
} from "./utils";

const MINUTE_MS = 60_000;
const NOW = Date.parse("2026-12-10T04:00:00.000Z");

const CHANGE: HeldChange = {
  summary: "Let cara sign in",
  needsPassphrase: false,
  run: () => Promise.resolve(),
  onFailed: () => {},
  opener: undefined,
  guardIds: ["flow"],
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

  it("confirms a sign-in newer than the held one on a clock that disagrees", () => {
    const newer = { id: "4012345", signedInAtMs: NOW - 30 * MINUTE_MS };

    expect(judgeReturnedSignIn(OPERATOR, newer, NOW)).toBe(
      SignInVerdicts.CONFIRMED,
    );
  });

  it("judges on the clock alone when the held sign-in has no time", () => {
    const held = { id: "4012345" };

    expect(judgeReturnedSignIn(held, fresh, NOW)).toBe(
      SignInVerdicts.CONFIRMED,
    );
    expect(judgeReturnedSignIn(held, OPERATOR, NOW)).toBe(
      SignInVerdicts.STILL_OLD,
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
    const held = holdChange(
      {
        summary: "Remove cara",
        effect: SaveEffects.TIGHTENING,
        send: () => Promise.resolve("9"),
        onSaved: (revision) => saved.push(revision),
        onFailed: () => {},
      },
      true,
      "flow",
    );

    await held.run(undefined);

    expect(held.summary).toBe("Remove cara");
    expect(saved).toEqual(["9"]);
  });

  it("names the flow's leave guard and its field's as the change's", () => {
    const change = {
      summary: "Daily cap",
      effect: SaveEffects.NEITHER,
      send: () => Promise.resolve("9"),
      onSaved: () => {},
      onFailed: () => {},
    };

    expect(
      holdChange({ ...change, guardId: "row" }, false, "flow").guardIds,
    ).toEqual(["flow", "row"]);
    expect(holdChange(change, false, "flow").guardIds).toEqual(["flow"]);
  });

  it("holds a change's read-back lines for the dialog", () => {
    const readBack = {
      lead: "Brief a push when all of these are true:",
      lines: [{ id: "ci", text: "Required CI has passed", mark: "new" }],
    } as const;
    const held = holdChange(
      {
        summary: "Trigger conditions",
        readBack,
        effect: SaveEffects.NEITHER,
        send: () => Promise.resolve("9"),
        onSaved: () => {},
        onFailed: () => {},
      },
      true,
      "flow",
    );

    expect(held.readBack).toEqual(readBack);
    expect(held.needsPassphrase).toBe(false);
  });

  it("holds a loosening change as needing the passphrase where it is on", async () => {
    const sent: (string | undefined)[] = [];
    const change = {
      summary: "Let cara sign in",
      effect: SaveEffects.LOOSENING,
      send: (passphrase: string | undefined) => {
        sent.push(passphrase);
        return Promise.resolve("9");
      },
      onSaved: () => {},
      onFailed: () => {},
    };

    const held = holdChange(change, true, "flow");
    await held.run("correct horse");

    expect(held.needsPassphrase).toBe(true);
    expect(holdChange(change, false, "flow").needsPassphrase).toBe(false);
    expect(sent).toEqual(["correct horse"]);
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

    expect(startWaiting(asking, 2, "correct horse")).toEqual({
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
    expect(isSignInFlow(startWaiting(asking, 1, undefined))).toBe(true);
    expect(isSignInFlow({ kind: SaveFlowKinds.IDLE })).toBe(false);
    expect(isSignInFlow({ kind: SaveFlowKinds.SAVING, change: CHANGE })).toBe(
      false,
    );
  });

  it("keeps a typed passphrase only for a change that needs it", () => {
    const needing = { ...CHANGE, needsPassphrase: true };
    const asking = askForSignIn({
      change: needing,
      madeBy: OPERATOR,
      nowMs: 1,
    });

    expect(startWaiting(asking, 1, "correct horse")).toMatchObject({
      passphrase: "correct horse",
    });
    expect(startWaiting(asking, 1, undefined)).not.toHaveProperty("passphrase");
  });

  it("asks for the passphrase alone, with the problem when it was wrong", () => {
    const asked = askForPassphrase({ change: CHANGE, madeBy: OPERATOR });
    const again = askForPassphrase({
      change: CHANGE,
      madeBy: OPERATOR,
      problem: PassphraseProblems.WRONG,
    });

    expect(asked).toEqual({
      kind: SaveFlowKinds.PASSPHRASE,
      change: CHANGE,
      madeBy: OPERATOR,
    });
    expect(again).toMatchObject({ problem: PassphraseProblems.WRONG });
  });

  it("knows every step that holds a change behind a dialog", () => {
    const asking = askForSignIn({ change: CHANGE, madeBy: OPERATOR, nowMs: 1 });
    const passphrase = askForPassphrase({ change: CHANGE, madeBy: OPERATOR });

    expect(isHoldingChange(asking)).toBe(true);
    expect(isHoldingChange(passphrase)).toBe(true);
    expect(isSignInFlow(passphrase)).toBe(false);
    expect(isHoldingChange({ kind: SaveFlowKinds.IDLE })).toBe(false);
    expect(
      isHoldingChange({ kind: SaveFlowKinds.SAVING, change: CHANGE }),
    ).toBe(false);
  });
});

describe("resumeRefusedSave", () => {
  const refused = { change: CHANGE, madeBy: OPERATOR, nowMs: 5000 };

  function refuse(code: ApiError["code"], status: number) {
    return resumeRefusedSave({
      ...refused,
      error: new ApiError(code, status, "/x"),
    });
  }

  it("asks for a sign-in when the server refuses its age", () => {
    expect(refuse(ApiErrorCodes.SIGN_IN_TOO_OLD, 403)).toEqual(
      askForSignIn(refused),
    );
  });

  it("asks for the passphrase the server says the change needs", () => {
    expect(refuse(ApiErrorCodes.SETTINGS_PASSPHRASE_REQUIRED, 403)).toEqual({
      kind: SaveFlowKinds.PASSPHRASE,
      change: { ...CHANGE, needsPassphrase: true },
      madeBy: OPERATOR,
    });
  });

  it("asks again, saying so, for a wrong passphrase", () => {
    expect(refuse(ApiErrorCodes.SETTINGS_PASSPHRASE_WRONG, 403)).toEqual({
      kind: SaveFlowKinds.PASSPHRASE,
      change: { ...CHANGE, needsPassphrase: true },
      madeBy: OPERATOR,
      problem: PassphraseProblems.WRONG,
    });
  });

  it("resumes nothing for the lock or any other failure", () => {
    expect(refuse(ApiErrorCodes.SETTINGS_PASSPHRASE_LOCKED, 429)).toBe(
      undefined,
    );
    expect(refuse(ApiErrorCodes.SETTING_LIST_FULL, 409)).toBeUndefined();
    expect(
      resumeRefusedSave({ ...refused, error: new TypeError("network") }),
    ).toBeUndefined();
  });
});

describe("isBlankPassphrase", () => {
  it("takes nothing typed, or only spaces, as no passphrase", () => {
    expect(isBlankPassphrase(undefined)).toBe(true);
    expect(isBlankPassphrase("")).toBe(true);
    expect(isBlankPassphrase(" \t")).toBe(true);
    expect(isBlankPassphrase(" correct horse ")).toBe(false);
  });
});
