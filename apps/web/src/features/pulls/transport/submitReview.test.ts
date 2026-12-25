// Submit mutation behavior: expected failure statuses map to typed result kinds
// the submit flow renders (fail-closed reload copy, clean re-login, upstream
// rejection); a malformed 2xx or a network throw reads as indeterminate.
import type { previewReviewSchema } from "@web/features/review/publication";
import {
  EXPECTED_VIEWER_HEADER,
  type PreviewReviewResponse,
  type ConfirmReviewBody,
  type SubmitReviewResponse,
} from "contract";
import type { Equals } from "types/utils";
import { describe, expect, it, vi } from "vitest";
import type { z } from "zod/v4";

import type * as ApiFetchModule from "../../../data/apiFetch";

vi.mock("../../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../../data/apiFetch";
import type { SubmitReviewResult } from "@web/features/review/utils";
import {
  previewReview,
  submitReview,
  type submittedReviewSchema,
} from "./submitReview";

const apiFetchMock = vi.mocked(apiFetch);

const SPAN = { viewerId: "101", base: "b".repeat(40), head: "c".repeat(40) };
true satisfies Equals<
  z.output<typeof submittedReviewSchema>,
  Extract<SubmitReviewResult, { kind: "submitted" }>
>;

/** Every field the parser reads is one the contract sends. */
true satisfies Equals<
  Exclude<
    keyof z.input<typeof submittedReviewSchema>,
    keyof SubmitReviewResponse
  >,
  never
>;

true satisfies Equals<
  z.output<typeof previewReviewSchema>,
  PreviewReviewResponse
>;
const PAYLOAD: ConfirmReviewBody = {
  previewId: "approved",
};

function run(): ReturnType<typeof submitReview> {
  return submitReview("424242", 7, SPAN, PAYLOAD);
}

describe("submitReview", () => {
  it("previews only reviewer input on the rendered span", async () => {
    const body = {
      outcome: "approve",
      body: "ok",
      includeReceipt: false,
    } as const;
    const preview = {
      previewId: "one",
      account: "sam",
      outcome: "approve",
      head: SPAN.head,
      body: "ok\n\n---\n\nSubmitted with MergeBrief",
      fallbackBody: "fallback words",
      comments: [
        {
          filePath: "two.ts",
          body: "check",
          startLine: 3,
          endLine: 4,
          side: "new",
          startSide: "old",
        },
      ],
    };
    apiFetchMock.mockResolvedValue(Response.json(preview));
    await expect(previewReview("424242", 7, SPAN, body)).resolves.toEqual({
      ok: true,
      value: preview,
    });
    expect(apiFetchMock).toHaveBeenCalledWith(
      `/api/repos/424242/pulls/7/review/preview?base=${SPAN.base}&head=${SPAN.head}`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify(body),
        headers: expect.objectContaining({
          [EXPECTED_VIEWER_HEADER]: SPAN.viewerId,
        }),
      }),
    );
  });

  it("refuses a preview for another head without publishing", async () => {
    apiFetchMock.mockClear();
    apiFetchMock.mockResolvedValue(
      Response.json({
        head: "other",
        account: "sam",
        outcome: "approve",
        body: "Submitted with MergeBrief",
        comments: [],
        previewId: "stale",
      }),
    );
    await expect(
      previewReview("424242", 7, SPAN, { outcome: "approve" }),
    ).resolves.toEqual({ ok: false, error: { kind: "rewritten" } });
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });

  it("POSTs the payload to the submit route and parses the 201", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          reviewId: 987001,
          commentsDegraded: false,
          commentsFolded: 0,
          commentsTotal: 2,
        }),
        {
          status: 201,
        },
      ),
    );
    await expect(run()).resolves.toEqual({
      kind: "submitted",
      reviewId: 987001,
      commentsFolded: 0,
      commentsTotal: 2,
    });
    expect(apiFetchMock).toHaveBeenCalledWith(
      `/api/repos/424242/pulls/7/review/confirm?base=${SPAN.base}&head=${SPAN.head}`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [EXPECTED_VIEWER_HEADER]: SPAN.viewerId,
        },
        body: JSON.stringify(PAYLOAD),
      },
    );
  });

  it("surfaces the folded and total counts for the receipt note", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          reviewId: 5,
          commentsDegraded: true,
          commentsFolded: 1,
          commentsTotal: 3,
        }),
        { status: 201 },
      ),
    );
    await expect(run()).resolves.toMatchObject({
      commentsFolded: 1,
      commentsTotal: 3,
    });
  });

  it("reads a 201 that carries no counts as indeterminate", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ reviewId: 5, commentsDegraded: false }), {
        status: 201,
      }),
    );
    await expect(run()).resolves.toEqual({ kind: "indeterminate" });
  });

  it("maps the wire pr-rewritten-since-read code to rewritten", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "pull request was rewritten since it was read",
          code: "pr-rewritten-since-read",
        }),
        { status: 409 },
      ),
    );
    await expect(run()).resolves.toEqual({ kind: "rewritten" });
  });

  it("maps pending-review-held to its own state, never upstream", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "an unsubmitted review of yours is open on GitHub",
          code: "pending-review-held",
        }),
        { status: 409 },
      ),
    );
    await expect(run()).resolves.toEqual({ kind: "pending-review-held" });
  });

  it("maps draft-anchor-orphaned to its own state, never upstream", async () => {
    // "upstream" copy would tell the reviewer GitHub rejected the review and
    // to retry shortly; GitHub was never called and a retry cannot succeed.
    apiFetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error:
            "this review holds a comment whose anchor no longer points at any code",
          code: "draft-anchor-orphaned",
        }),
        { status: 409 },
      ),
    );
    await expect(run()).resolves.toEqual({ kind: "orphaned-draft" });
  });

  it("maps the claim refusals to their own kinds, never upstream", async () => {
    for (const [code, kind] of [
      ["draft-publish-pending", "publish-pending"],
      ["draft-publish-in-doubt", "publish-in-doubt"],
      ["review-not-delivered", "not-delivered"],
      ["review-preview-expired", "preview-expired"],
      ["review-already-delivered", "already-delivered"],
      ["review-delivery-unconfirmed", "delivery-unconfirmed"],
    ] as const) {
      apiFetchMock.mockResolvedValue(
        new Response(JSON.stringify({ error: "conflict", code }), {
          status: 409,
        }),
      );
      await expect(run()).resolves.toEqual({ kind });
    }
  });

  it("maps 404 to not-found", async () => {
    apiFetchMock.mockResolvedValue(new Response("{}", { status: 404 }));
    await expect(run()).resolves.toEqual({ kind: "not-found" });
  });

  it.each([500, 502, 503])(
    "leaves the delivery open on a %i that names no cause",
    async (status) => {
      apiFetchMock.mockResolvedValue(new Response("{}", { status }));
      await expect(run()).resolves.toEqual({ kind: "indeterminate" });
    },
  );

  it("maps every previously-swallowed coded failure deliberately", async () => {
    for (const [code, kind] of [
      // Deterministic 413: an over-long review body; retry-as-is never clears.
      ["request-too-large", "invalid"],
      ["invalid-request", "invalid"],
      ["attachment-unsupported-type", "invalid"],
      ["no-repo-write-access", "no-write-access"],
      ["pr-changed-since-read", "rewritten"],
      ["forbidden", "upstream"],
      ["github-permission", "github-permission"],
      ["scope-exceeded", "upstream"],
      ["human-only", "upstream"],
      ["draft-already-published", "upstream"],
      ["github-unavailable", "upstream"],
      ["internal-error", "indeterminate"],
    ] as const) {
      apiFetchMock.mockResolvedValue(
        new Response(JSON.stringify({ error: "refused", code }), {
          status: 502,
        }),
      );
      await expect(run()).resolves.toEqual({ kind });
    }
  });
});
