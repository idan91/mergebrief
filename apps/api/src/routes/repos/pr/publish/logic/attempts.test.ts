import { GitHubApiErrorCodes } from "github";
import { describe, expect, it } from "vitest";
import {
  UnsettledCauses,
  type ThreadsUnsettledFailure,
  type UnsettledCause,
} from "../types";
import { planFirstAttempt, planNextAttempt } from "./attempts";

const NOW = Date.now();
const DEADLINE = new Date(NOW + 150_000);

function makeFailure(
  cause: UnsettledCause,
  waitMs?: number,
): ThreadsUnsettledFailure {
  const error = { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "failed" };
  const failure = { kind: "threads-unsettled", cause, error } as const;
  if (waitMs === undefined) {
    return failure;
  }
  return { ...failure, resumeAt: new Date(NOW + waitMs) };
}

describe("planFirstAttempt", () => {
  it.each([
    { comments: 0, threadsPerRequest: 1 },
    { comments: 2, threadsPerRequest: 1 },
    { comments: 3, threadsPerRequest: 10 },
    { comments: 64, threadsPerRequest: 10 },
  ])(
    "sends $comments comments $threadsPerRequest to a request",
    ({ comments, threadsPerRequest }) => {
      expect(planFirstAttempt(comments)).toEqual({
        threadsPerRequest,
        isRestart: false,
        hasWaited: false,
      });
    },
  );
});

describe("planNextAttempt", () => {
  const first = planFirstAttempt(64);

  it("halves a request that went unanswered, then sends one by one", () => {
    const unanswered = makeFailure(UnsettledCauses.UNANSWERED);

    const second = planNextAttempt(first, unanswered, DEADLINE);
    expect(second).toMatchObject({ threadsPerRequest: 5, isRestart: true });

    const third = second && planNextAttempt(second, unanswered, DEADLINE);
    expect(third).toMatchObject({ threadsPerRequest: 1, isRestart: true });

    expect(third && planNextAttempt(third, unanswered, DEADLINE)).toBe(
      undefined,
    );
  });

  it("sends one by one after a review that held something else", () => {
    const unverified = makeFailure(UnsettledCauses.UNVERIFIED);

    expect(planNextAttempt(first, unverified, DEADLINE)).toMatchObject({
      threadsPerRequest: 1,
      isRestart: true,
    });
  });

  it("waits out one rate limit and sends the same again", () => {
    const limited = makeFailure(UnsettledCauses.RATE_LIMITED, 60_000);

    const second = planNextAttempt(first, limited, DEADLINE);
    expect(second).toEqual({
      threadsPerRequest: 10,
      isRestart: true,
      hasWaited: true,
    });
    expect(second && planNextAttempt(second, limited, DEADLINE)).toBe(
      undefined,
    );
  });

  it("gives up on a wait that leaves no time to send it all", () => {
    const limited = makeFailure(UnsettledCauses.RATE_LIMITED, 121_000);

    expect(planNextAttempt(first, limited, DEADLINE)).toBeUndefined();
  });
});
