import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import {
  COMBINED_FILTER_SHA256,
  COMBINED_PROMPT,
  COMBINED_PROMPT_SHA256,
  parseCombinedAnswer,
} from "../../../src/combined/answer";

it("pins the prompt bytes and filter manifest", () => {
  const digest = createHash("sha256").update(COMBINED_PROMPT).digest("hex");
  expect(digest).toBe(COMBINED_PROMPT_SHA256);
  expect(digest).toBe(
    "b6810bdd0bc8688900e90cfd1e978c44d805d52f128af85f6b096ce7f740db46",
  );
  expect(COMBINED_FILTER_SHA256).toBe(
    "72f7d84756c929fef2e2676ddd7b7740957ac0f3fc73e6782f5ed186b2d374c2",
  );
});

const RESPONSE = `Readers can keep their place.

1. **Saved position**
   Reopening restores the line.

   | Saved | Line |
   | :--- | ---: |
   | No | 1 |
   | Yes | 9 |

### 2) Recovery
Missing files open the list.

## Evidence
- 1 | first | test | new | 8-9
1 | related | documentation | old | 12
1 | related | code | new | \`6–6\`
2 | first | code | old | 10-11`;

it("keeps named outcomes, cells and ordered inclusive ranges", () => {
  const result = parseCombinedAnswer(RESPONSE);
  expect(result).toEqual({
    ok: true,
    value: {
      lead: "Readers can keep their place.",
      wordCount: 25,
      outcomes: [
        {
          id: "1",
          title: "Saved position",
          explanation: "Reopening restores the line.",
          table: [
            ["Saved", "Line"],
            ["No", "1"],
            ["Yes", "9"],
          ],
          first: { kind: "test", side: "new", startId: 8, endId: 9 },
          related: [
            { kind: "documentation", side: "old", startId: 12, endId: 12 },
            { kind: "code", side: "new", startId: 6, endId: 6 },
          ],
        },
        {
          id: "2",
          title: "Recovery",
          explanation: "Missing files open the list.",
          first: { kind: "code", side: "old", startId: 10, endId: 11 },
          related: [],
        },
      ],
    },
  });
});

it("counts numbered headings and table cells toward 150 words", () => {
  const limit = "row ".repeat(125);
  const atLimit = RESPONSE.replace("Readers", limit + "Readers");
  expect(parseCombinedAnswer(atLimit).ok).toBe(true);
  const overLimit = atLimit.replace("Yes", "Yes again");
  expect(parseCombinedAnswer(overLimit).ok).toBe(false);
});

it.each([
  ["no lead", "Readers can keep their place.", ""],
  ["skipped number", "2) Recovery", "3) Recovery"],
  ["empty outcome", "Missing files open the list.", ""],
  ["broken table", "| :--- | ---: |", "| --- |"],
  ["truncated table", "| Yes | 9 |", "| Yes |"],
  ["extra prose after table", "| Yes | 9 |", "| Yes | 9 |\nMore."],
  ["broken heading", "1. **Saved", "1." + " ".repeat(20_000) + "a\rb"],
  ["hidden control", "Readers", "\u202eReaders"],
  ["external link", "Readers", "[Readers](https://example.com)"],
  ["active markup", "Saved position", "<script>test()</script>"],
  ["tool action", "Readers", "javascript:prompt()"],
  ["missing first", "1 | first", "1 | related"],
  ["repeated first", "1 | related", "1 | first"],
  ["unknown outcome", "1 | related", "3 | related"],
  ["unknown role", "1 | related", "1 | main"],
  ["invalid side", "test | new", "test | right"],
  ["invalid kind", "test | new", "comment | new"],
  ["incomplete range", "10-11", "10-"],
  ["invalid decimal", "10-11", "1e3"],
  ["leading zero", "10-11", "010"],
  ["unsafe integer", "10-11", "9007199254740992"],
  ["extra field", "10-11", "10-11 |"],
  ["trailing output", "10-11", "10-11\nOther"],
])("rejects %s", (_reason, before, after) => {
  const result = parseCombinedAnswer(RESPONSE.replace(before, after));
  expect(result).toEqual({ ok: false, error: "invalid-answer" });
});

it("rejects a response cut off during a related range", () => {
  const cut = RESPONSE + "\n2 | related | test | old | 15-";
  expect(parseCombinedAnswer(cut).ok).toBe(false);
});

it("requires two to four outcomes even when all first links are supplied", () => {
  const lead = "Reviewers can resume.";
  const makeResponse = (count: number) => {
    const ids = Array.from({ length: count }, (_, index) => index + 1);
    const prose = ids.map((id) => `${id}. Section ${id}\nDetails.`);
    const rows = ids.map((id) => `${id} | first | code | new | ${id}`);
    return [lead, ...prose, "Evidence", ...rows].join("\n");
  };
  expect(parseCombinedAnswer(makeResponse(1)).ok).toBe(false);
  expect(parseCombinedAnswer(makeResponse(4)).ok).toBe(true);
  expect(parseCombinedAnswer(makeResponse(5)).ok).toBe(false);
});

it("keeps both lines of the lead and accepts a bold Evidence heading", () => {
  const response = RESPONSE.replace(
    "place.",
    "place.\nTheir position persists.",
  ).replace("## Evidence", "**Evidence**");
  const result = parseCombinedAnswer(response);
  expect(result.ok && result.value.lead).toBe(
    "Readers can keep their place.\nTheir position persists.",
  );
});

it("refuses a missing response at the parsing seam", () => {
  expect(parseCombinedAnswer(undefined)).toEqual({
    ok: false,
    error: "invalid-answer",
  });
});

it("rejects excessive answers even below the word count", () => {
  const padded = RESPONSE.replace("Readers", "a".repeat(65_536));
  expect(parseCombinedAnswer(padded).ok).toBe(false);
  const repeated = RESPONSE + "\n1 | related | code | new | 1-2".repeat(512);
  expect(parseCombinedAnswer(repeated).ok).toBe(false);
});

it("accepts dotted names but refuses a URL following a long name", () => {
  const name = "a.".repeat(16_000);
  expect(parseCombinedAnswer(RESPONSE.replace("Readers", name)).ok).toBe(true);
  const url = name + "scheme://bad.invalid";
  expect(parseCombinedAnswer(RESPONSE.replace("Readers", url)).ok).toBe(false);
});

it.each([
  ["**1. Saved position**", "## **Evidence:**"],
  ["### **1. Saved position**", "**Evidence**:"],
  ["**1.** Saved position", "Evidence:"],
  ["1. **Saved position**", "**Evidence:**"],
])("accepts presentation-only Markdown in %s and %s", (title, heading) => {
  const response = RESPONSE.replace("1. **Saved position**", title).replace(
    "## Evidence",
    heading,
  );
  expect(parseCombinedAnswer(response)).toEqual(parseCombinedAnswer(RESPONSE));
});

it.each([
  "**1. Saved position** Reopening restores the line.",
  "1. **Saved position** Reopening restores the line.",
  "**1. Saved position** — Reopening restores the line.",
])("keeps the first sentence after an inline heading %#", (line) => {
  const response = RESPONSE.replace(
    "1. **Saved position**\n   Reopening restores the line.",
    line,
  );
  expect(parseCombinedAnswer(response)).toEqual(parseCombinedAnswer(RESPONSE));
});

it.each([
  ["**1. Saved position**", "Evidence: ignored"],
  ["**1. Saved position**", "**Evidence:"],
  ["**3. Saved position**", "Evidence:"],
  ["**1. Saved position** [link](https://bad.invalid)", "Evidence:"],
  ["**1. Saved position** <img>", "Evidence:"],
  ["**1. Saved position** " + "extra ".repeat(128), "Evidence:"],
])("rejects malformed or unsafe inline headings %#", (title, heading) => {
  const response = RESPONSE.replace("1. **Saved position**", title).replace(
    "## Evidence",
    heading,
  );
  expect(parseCombinedAnswer(response).ok).toBe(false);
});
