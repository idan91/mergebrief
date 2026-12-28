import { expect, it } from "vitest";
import { findJsonObject } from "../src/validation/json-object";

function hasAnswer(value: unknown): boolean {
  return typeof value === "object" && value !== null && "answer" in value;
}

it.each([
  ["a bare object", '{"answer":1}'],
  ["a fenced object", '```json\n{"answer":1}\n```'],
  ["narration in braces", 'I read {the diff}. {"answer":1} Done.'],
  ["an echoed schema first", '{"answer":"number"}\n{"answer":1}'],
])("reads %s", (_reason, text) => {
  expect(findJsonObject(text)).toEqual({ answer: 1 });
});

it("keeps braces and quotes inside strings", () => {
  const value = { answer: 'a } b { \\" c' };
  expect(findJsonObject(`Here: ${JSON.stringify(value)}`)).toEqual(value);
});

it("passes over objects the caller does not accept", () => {
  const text = '{"answer":1}\n{"note":"end"}';
  expect(findJsonObject(text)).toEqual({ note: "end" });
  expect(findJsonObject(text, hasAnswer)).toEqual({ answer: 1 });
  expect(
    findJsonObject('{"answer":[{"note":"a"},{"note":', hasAnswer),
  ).toBeUndefined();
});

it("finds nothing in prose and stops on a flood of braces", () => {
  expect(findJsonObject("No answer.")).toBeUndefined();
  const flood = "{".repeat(100_000) + '{"answer":1}';
  expect(findJsonObject(flood)).toBeUndefined();
});
