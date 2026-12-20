import { expect, it } from "vitest";
import { findCaller, readValues } from "../../../src/combined/callers/source";

const path = "src/time.ts";
const ref = "b".repeat(40);
const declaration = "export const POLL_MS = 10_000;";
const source = { path, ref, text: declaration, blobSha: "a".repeat(40) };
const change = {
  symbol: "POLL_MS",
  before: { path, ref: "c".repeat(40), value: 30000, from: 1, to: 1 },
  after: { path, ref, value: 10000, from: 1, to: 1 },
};
const statement = 'import { POLL_MS as delay } from "../time";';
function findUse(text: string) {
  return findCaller({ ...source, path: "src/pages/Brief.tsx", text }, [change]);
}

it("binds only a changed numeric constant on the supplied line", () => {
  const rows = new Map([[1, declaration]]);
  expect(readValues(source, rows)?.get(change.symbol)).toEqual(change.after);
  expect(readValues(source, new Map([[2, declaration]]))?.size).toBe(0);
  expect(
    readValues(source, new Map([[1, "export const POLL_MS = 1;"]]))?.size,
  ).toBe(0);
});
it.each([
  "const LOCAL = 10;",
  "export let COUNT = 10;",
  "export const VALUE = getValue();",
  "export const HUGE = 1e30;",
])("rejects a nonliteral or nonconstant export %s", (text) => {
  expect(readValues({ ...source, text }, new Map([[1, text]]))?.size).toBe(0);
});
it("resolves the imported binding without evaluating the caller", () => {
  expect(findUse(statement + "\nsetInterval(refresh, delay);")).toEqual({
    ...change,
    use: { ref, path: "src/pages/Brief.tsx", from: 2, to: 2 },
  });
});
it.each([
  "run(settings.delay);",
  "function show(delay: number) { run(delay); }",
  "// use(delay)",
  "run('delay');",
  "type Poll = typeof delay;",
])("ignores an unrelated reference %s", (text) => {
  expect(findUse(statement + "\n" + text)).toBe("unverified");
});
