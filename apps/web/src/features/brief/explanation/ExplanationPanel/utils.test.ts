import { expect, it } from "vitest";
import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import { RunFailures, type RunReading } from "./types";
import {
  canRetry,
  classifyReason,
  classifyStartError,
  deriveRun,
  isOvertaken,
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
  openError: null,
  outdated: false,
  turnedOff: false,
  checking: false,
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
  ["too-large", "tooLarge"],
  ["no-source-rows", "noCode"],
  ["invalid-comparison", "unavailable"],
  ["unavailable", "unavailable"],
  ["subscription-unavailable", "setup"],
  ["custom-address", "customAddress"],
  ["disabled", "disabled"],
  ["settings-changed", "settings"],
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

it("says an estimate ran out, not that the pull request changed", () => {
  const code = ApiErrorCodes.EXPLANATION_ESTIMATE_EXPIRED;
  const error = new ApiError(code, 409, "/path");
  expect(classifyStartError(error)).toBe("expired");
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

const gone = new ApiError(ApiErrorCodes.NOT_FOUND, 404, "/path");

it("says explanations were turned off rather than out of reach", () => {
  const off = { ...quiet, turnedOff: true };
  const failure = "disabled";
  expect(deriveRun({ ...off, attempt })).toMatchObject({ failure });
  expect(deriveRun({ ...off, startError: gone })).toMatchObject({ failure });
});

it("looks at the settings before it says access is lost", () => {
  const reading = { ...quiet, attempt, statusError: gone };
  expect(deriveRun({ ...reading, checking: true })).toMatchObject({
    phase: "running",
  });
  expect(deriveRun(reading)).toMatchObject({ failure: "denied" });
});

it("stops the wait for a run far past any time limit", () => {
  const stuck = { ...attempt, elapsedMs: 4_800_000 };
  const run = deriveRun({ ...quiet, attempt: stuck });
  expect(run).toEqual({ phase: "failed", failure: "lost" });
});

it("keeps following a run that is still queued after half an hour", () => {
  const queued = { ...attempt, elapsedMs: 1_800_000 };
  const run = deriveRun({ ...quiet, attempt: queued });
  expect(run).toMatchObject({ phase: "running", stage: "waiting" });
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

it("rests once a finished explanation is out of date", () => {
  const done = { ...attempt, state: "completed" } as const;
  const reading = { ...quiet, attempt: done, missing: true, outdated: true };
  expect(deriveRun(reading)).toEqual({ phase: "idle" });
});

it("says why an unconfirmed run ended and lets it be tried again", () => {
  const uncertain = {
    ...attempt,
    state: "uncertain",
    reason: "timeout",
  } as const;
  expect(deriveRun({ ...quiet, attempt: uncertain })).toEqual({
    phase: "failed",
    failure: "timeout",
  });
  expect(canRetry("timeout")).toBe(true);
});

it("offers another try only where it can end differently", () => {
  const final = Object.values(RunFailures).filter(
    (failure) => !canRetry(failure),
  );
  expect(final.toSorted()).toEqual(["denied", "noCode", "tooLarge"]);
});

it("gives way to a later shared run, but not from a reused answer", () => {
  const own = { ...attempt, state: "failed" } as const;
  const later = { ...attempt, id: "6", startedAt: "2026-12-20T12:05:00.000Z" };
  expect(isOvertaken(own, later)).toBe(true);
  expect(isOvertaken(later, own)).toBe(false);
  expect(isOvertaken({ ...own, state: "completed" }, later)).toBe(false);
  expect(isOvertaken(own, undefined)).toBe(false);
});
