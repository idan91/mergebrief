import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import {
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
} from "../../src/explanation/answer";
import { JOIN_PROMPT, JOIN_PROMPT_SHA256 } from "../../src/explanation/join";

vi.mock("../../src/explanation/consts", () => ({ RANK_BY_CONSEQUENCE: true }));

it.each([
  [EXPLANATION_PROMPT, EXPLANATION_PROMPT_SHA256],
  [JOIN_PROMPT, JOIN_PROMPT_SHA256],
])("pins the consequence ordering variant", (prompt, digest) => {
  expect(prompt).toContain("by consequence for people and callers");
  expect(createHash("sha256").update(prompt).digest("hex")).toBe(digest);
});
