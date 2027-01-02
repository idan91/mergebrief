// Inline post-now transport: every failure is a result kind the own-draft flow
// renders; a malformed 2xx or a network throw is indeterminate.
import { describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../../data/apiFetch";

vi.mock("../../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import type { CreateInlineCommentBody } from "contract";

import { apiFetch } from "../../../data/apiFetch";
import { postInlineComment } from "./postComment";

const apiFetchMock = vi.mocked(apiFetch);

const SPAN = { base: "b".repeat(40), head: "a".repeat(40) };
const PAYLOAD: CreateInlineCommentBody = { draftId: "9001" };
const PATH = `/api/repos/42/pulls/7/comments?base=${SPAN.base}&head=${SPAN.head}`;

describe("postInlineComment", () => {
  it("posts the payload to the PR comments endpoint and returns both ids", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ commentId: 3_600_000_001, reviewId: 42 }), {
        status: 201,
      }),
    );
    await expect(postInlineComment("42", 7, SPAN, PAYLOAD)).resolves.toEqual({
      kind: "posted",
      commentId: 3_600_000_001,
      reviewId: 42,
    });
    expect(apiFetchMock).toHaveBeenCalledWith(PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(PAYLOAD),
    });
  });

  it("returns posted without reviewId when GitHub assigned none", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ commentId: 5 }), { status: 201 }),
    );
    await expect(postInlineComment("42", 7, SPAN, PAYLOAD)).resolves.toEqual({
      kind: "posted",
      commentId: 5,
    });
  });

  it("maps expected failures to result kinds, 409 stale included", async () => {
    for (const [status, kind] of [
      [404, "not-found"],
      [409, "stale"],
      [400, "invalid"],
      [502, "upstream"],
    ] as const) {
      apiFetchMock.mockResolvedValue(new Response("{}", { status }));
      await expect(postInlineComment("42", 7, SPAN, PAYLOAD)).resolves.toEqual({
        kind,
      });
    }
  });

  it("gives each 409 code its own kind", async () => {
    for (const [code, kind] of [
      ["draft-anchor-orphaned", "orphaned-anchor"],
      ["draft-already-published", "already-published"],
      ["draft-publish-pending", "publish-pending"],
      ["draft-publish-in-doubt", "publish-in-doubt"],
      ["pr-changed-since-read", "stale"],
      ["pr-rewritten-since-read", "stale"],
    ] as const) {
      apiFetchMock.mockResolvedValue(
        new Response(JSON.stringify({ error: "conflict", code }), {
          status: 409,
        }),
      );
      await expect(postInlineComment("42", 7, SPAN, PAYLOAD)).resolves.toEqual({
        kind,
      });
    }
  });

  it("maps every previously-swallowed coded failure deliberately", async () => {
    for (const [code, kind] of [
      // Deterministic 413: the body is too long; retrying as-is never clears
      // it. `invalid` copy says edit the draft, the only honest advice.
      ["request-too-large", "invalid"],
      ["github-unavailable", "upstream"],
    ] as const) {
      apiFetchMock.mockResolvedValue(
        new Response(JSON.stringify({ error: "refused", code }), {
          status: 502,
        }),
      );
      await expect(postInlineComment("42", 7, SPAN, PAYLOAD)).resolves.toEqual({
        kind,
      });
    }
  });

  it("maps a github-permission 403 to its own kind, never upstream", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ error: "forbidden", code: "github-permission" }),
        { status: 403 },
      ),
    );
    await expect(postInlineComment("42", 7, SPAN, PAYLOAD)).resolves.toEqual({
      kind: "github-permission",
    });
  });

  it("reads a malformed 2xx as indeterminate", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ nope: true }), { status: 201 }),
    );
    await expect(postInlineComment("42", 7, SPAN, PAYLOAD)).resolves.toEqual({
      kind: "indeterminate",
    });
  });
});
