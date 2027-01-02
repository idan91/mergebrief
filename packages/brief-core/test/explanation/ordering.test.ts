import { createHash } from "node:crypto";
import type { ExplanationAnswer, ExplanationPassage } from "types/explanation";
import { expect, it, vi } from "vitest";
import {
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
} from "../../src/explanation/answer";
import {
  JOIN_PROMPT,
  JOIN_PROMPT_SHA256,
  joinExplanationParts,
} from "../../src/explanation/join";

vi.mock("../../src/explanation/consts", () => ({ RANK_BY_CONSEQUENCE: true }));

it.each([
  [EXPLANATION_PROMPT, EXPLANATION_PROMPT_SHA256],
  [JOIN_PROMPT, JOIN_PROMPT_SHA256],
])("pins the consequence ordering variant", (prompt, digest) => {
  expect(prompt).toContain("by consequence for people and callers");
  expect(createHash("sha256").update(prompt).digest("hex")).toBe(digest);
});

const PASSAGE: ExplanationPassage = {
  kind: "code",
  path: "src/booking.ts",
  ref: "b".repeat(40),
  side: "new",
  hunk: 0,
  startId: 6,
  endId: 6,
  startLine: 1,
  endLine: 1,
  lines: ["move();"],
};

it("ranks a late consequence ahead of the title and appends omissions once", () => {
  const titles = ["Move a booking", "Refund a booking", "Keep the price"];
  const part: ExplanationAnswer = {
    headline: "About bookings.",
    summary: "",
    outcomes: [...titles, "Send a receipt"].map((title, index) => ({
      id: String(index + 1),
      title,
      explanation: `${title}, in full.`,
      first: PASSAGE,
      related: [],
      gaps: [],
    })),
  };
  const reply = {
    headline: "Guests move a stay.",
    sections: [
      { title: "Payments", text: "Guests pay.", points: [4, 4, 99, 2] },
      { title: "Moving", text: "Guests move a stay.", points: [1, 4] },
    ],
    check: { text: "Check the receipt.", point: 4 },
  };

  const joined = joinExplanationParts({
    reply: JSON.stringify(reply),
    answers: [part],
    explained: [],
    missing: [],
  });

  expect(joined).toMatchObject({
    ok: true,
    value: {
      outcomes: [
        { title: "Send a receipt", section: 1 },
        { title: "Refund a booking", section: 1 },
        { title: "Keep the price", section: 1 },
        { title: "Move a booking", section: 2 },
      ],
      check: { text: "Check the receipt.", outcomeId: "1" },
    },
  });
});
