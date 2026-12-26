import { describe, expect, it } from "vitest";
import { ReviewOutcomes } from "types/reviews";
import { projectReview } from "./projection";

describe("review projection", () => {
  it("keeps the Receipt private until this review opts in", () => {
    const state = {
      drafts: [],
      receipt: { read: 0, chunks: 5, addressed: 1, dismissed: 2, open: 3 },
    };
    const input = { outcome: ReviewOutcomes.APPROVE, body: "Checked polling" };
    expect(projectReview(input, state)).toEqual({
      ok: true,
      value: {
        body: "Checked polling\n\n---\n\nSubmitted with MergeBrief",
        comments: [],
        outcome: "approve",
      },
    });
    expect(
      projectReview({ ...input, includeReceipt: true }, state),
    ).toMatchObject({
      ok: true,
      value: {
        body: "Checked polling\n\n---\n\nSubmitted with MergeBrief: 0/5 chunks read · 1 flag addressed · 2 dismissed · 3 open · 0 comments",
      },
    });
  });
});
