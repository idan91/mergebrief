import { expect, it } from "vitest";
import { describeError } from "../../src/task/explanation-consumer/describe-error";

const REPLY = "private reply\n    at private (reply.ts:1:1)";

function catchError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("Nothing was thrown");
}

it("names a database error and its cause", () => {
  const cause = new Error("connection terminated");
  const error = new Error("Failed query: select 1", { cause });

  expect(describeError(error)).toBe(
    "Failed query: select 1: connection terminated",
  );
});

it("keeps the reason fetch gives as a cause", () => {
  const cause = new Error("connect ECONNREFUSED 10.0.0.1:443");

  expect(describeError(new TypeError("fetch failed", { cause }))).toBe(
    "fetch failed: connect ECONNREFUSED 10.0.0.1:443",
  );
});

it.each([
  ["SyntaxError", () => JSON.parse(REPLY)],
  ["TypeError", () => "title" in (REPLY as unknown as object)],
])("names a %s and its place without the value it quotes", (name, run) => {
  const error = catchError(run);
  expect(String(error)).toContain("private");

  const described = describeError(error);

  expect(described).toMatch(new RegExp(`^${name} at `));
  expect(described).not.toContain("private");
});
