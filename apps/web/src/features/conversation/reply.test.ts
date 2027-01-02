// Reply transport: every failure is a result kind the composer renders; a
// malformed 2xx or a network throw is indeterminate, the reply may have posted.
import { describe, expect, it, vi } from "vitest";

import type * as ApiFetchModule from "../../data/apiFetch";

vi.mock("../../data/apiFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof ApiFetchModule>();
  return { ...actual, apiFetch: vi.fn() };
});

import { apiFetch } from "../../data/apiFetch";
import { postConversationReply } from "./reply";

const apiFetchMock = vi.mocked(apiFetch);
const SPAN = { base: "b".repeat(40), head: "a".repeat(40) };
const SPAN_QUERY = `base=${SPAN.base}&head=${SPAN.head}`;

describe("postConversationReply", () => {
  it("posts the body to the thread's root comment and returns the created id", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ commentId: 3_600_000_001 }), {
        status: 201,
      }),
    );
    await expect(
      postConversationReply("42", 7, SPAN, 3_538_588_388, "a follow-up"),
    ).resolves.toEqual({ kind: "posted", commentId: 3_600_000_001 });
    expect(apiFetchMock).toHaveBeenCalledWith(
      `/api/repos/42/pulls/7/comments/3538588388/replies?${SPAN_QUERY}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "a follow-up" }),
      },
    );
  });

  it("maps expected failures to result kinds", async () => {
    for (const [status, kind] of [
      [401, "unauthorized"],
      [404, "not-found"],
      [400, "invalid"],
      [502, "upstream"],
    ] as const) {
      apiFetchMock.mockResolvedValue(new Response("{}", { status }));
      await expect(
        postConversationReply("42", 7, SPAN, 1, "x"),
      ).resolves.toEqual({
        kind,
      });
    }
  });

  it("reads an over-long reply as invalid, since a retry never clears", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ error: "refused", code: "request-too-large" }),
        { status: 413 },
      ),
    );

    await expect(postConversationReply("42", 7, SPAN, 1, "x")).resolves.toEqual(
      { kind: "invalid" },
    );
  });

  it("reads a malformed 2xx as indeterminate", async () => {
    apiFetchMock.mockResolvedValue(
      new Response(JSON.stringify({ nope: true }), { status: 201 }),
    );
    await expect(postConversationReply("42", 7, SPAN, 1, "x")).resolves.toEqual(
      { kind: "indeterminate" },
    );
  });

  it("reads a network throw as indeterminate", async () => {
    apiFetchMock.mockRejectedValue(new TypeError("network down"));
    await expect(postConversationReply("42", 7, SPAN, 1, "x")).resolves.toEqual(
      { kind: "indeterminate" },
    );
  });
});
