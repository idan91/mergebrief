import { expect, it } from "vitest";
import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import { RunFailures, type RunReading } from "./types";
import {
  canRetry,
  classifyReason,
  classifyStartError,
  deriveRun,
} from "./utils";

const attempt = {
  id: "4",
  state: "waiting",
  startedAt: "2026-12-20T12:00:00.000Z",
  elapsedMs: 3_000,
} as const;
const quiet: RunReading = {
  starting: false,
  refusal: undefined,
  startError: null,
  attempt: undefined,
  statusError: null,
  missing: false,
};

it.each([
  ["validation", "answer"],
  ["reply-too-long", "answer"],
  ["no-json", "answer"],
  ["no-headline", "answer"],
  ["no-outcomes", "answer"],
  ["invalid-packet", "answer"],
  ["no-verified-passage", "answer"],
  ["unstorable-answer", "answer"],
  ["wrong-revision", "changed"],
  ["stale", "changed"],
  ["timeout", "timeout"],
  ["provider", "provider"],
  ["budget", "limit"],
  ["input-limit", "tooLarge"],
  ["subscription-unavailable", "setup"],
  ["disabled", "disabled"],
  ["a-newer-code", "other"],
  [undefined, "other"],
])("groups the server's %s under %s", (reason, failure) => {
  expect(classifyReason(reason)).toBe(failure);
});

it.each([
  [403, "denied"],
  [409, "changed"],
  [400, "unavailable"],
  [429, "limit"],
  [503, "unconfirmed"],
])("reads a %i answer to the request as %s", (status, failure) => {
  const error = new ApiError(ApiErrorCodes.MALFORMED, status, "/path");
  expect(classifyStartError(error)).toBe(failure);
});

it("cannot tell whether a dropped connection started a run", () => {
  expect(classifyStartError(new TypeError("offline"))).toBe("unconfirmed");
});

it("keeps following a run the failed request turned out to have started", () => {
  const run = deriveRun({
    ...quiet,
    startError: new Error("offline"),
    attempt,
  });
  expect(run).toEqual({ phase: "running", stage: "waiting", elapsedMs: 3_000 });
});

it("stops the wait when the status can no longer be read", () => {
  const run = deriveRun({
    ...quiet,
    attempt,
    statusError: new Error("offline"),
  });
  expect(run).toEqual({ phase: "failed", failure: "lost" });
});

it("stops the wait for a run far past any time limit", () => {
  const stuck = { ...attempt, elapsedMs: 1_200_000 };
  const run = deriveRun({ ...quiet, attempt: stuck });
  expect(run).toEqual({ phase: "failed", failure: "lost" });
});

it("fails a finished run whose explanation is not there", () => {
  const done = { ...attempt, state: "completed" } as const;
  expect(deriveRun({ ...quiet, attempt: done })).toMatchObject({
    phase: "running",
    stage: "opening",
  });
  expect(deriveRun({ ...quiet, attempt: done, missing: true })).toEqual({
    phase: "failed",
    failure: "unavailable",
  });
});

it("says why an unconfirmed run ended, then that it blocks a new one", () => {
  const uncertain = {
    ...attempt,
    state: "uncertain",
    reason: "timeout",
  } as const;
  expect(deriveRun({ ...quiet, attempt: uncertain })).toEqual({
    phase: "failed",
    failure: "timeout",
  });
  const joined = { ...uncertain, disposition: "joined" } as const;
  expect(deriveRun({ ...quiet, attempt: joined })).toEqual({
    phase: "failed",
    failure: "blocked",
  });
});

it("offers another try only where it can end differently", () => {
  const final = Object.values(RunFailures).filter(
    (failure) => !canRetry(failure),
  );
  expect(final.toSorted()).toEqual(["blocked", "denied", "tooLarge"]);
});
