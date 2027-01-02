import { describe, expect, it } from "vitest";
import { BlobReadKinds, PrSpanFailureKinds } from "brief-core/pr-span";
import {
  GitHubApiErrorCodes,
  RepoFileKinds,
  type GitHubCallFailure,
} from "github";
import { buildApiPrSpanSource, type SpanReader } from "./span-source";
import { makeNeverAbortingSignal } from "../../../../../../test/signals";

const SPAN = { base: "a".repeat(40), head: "b".repeat(40) };
const BLOB = { path: "src/a.ts", ref: "b".repeat(40), maxBytes: 1024 };
const DEADLINE_MS = 25_000;

function makeFailure(
  code: GitHubCallFailure["code"],
  status?: number,
): GitHubCallFailure {
  const failure: {
    code: GitHubCallFailure["code"];
    message: string;
    status?: number;
  } = { code, message: "refused" };
  if (status !== undefined) {
    failure.status = status;
  }
  return failure as GitHubCallFailure;
}

function stubReader(overrides: Partial<SpanReader> = {}): SpanReader {
  return {
    fetchCheckedCompareDiff: async () => ({ ok: true, value: "diff" }),
    fetchMergeBase: async () => ({ ok: true, value: "m".repeat(40) }),
    fetchRepoFile: async () => ({
      ok: true,
      value: { kind: RepoFileKinds.ABSENT },
    }),
    fetchRepoFileTexts: async () => ({ ok: true, value: ["text"] }),
    ...overrides,
  };
}

describe("buildApiPrSpanSource", () => {
  it("reads a revoked installation as unavailable and keeps the failure", async () => {
    const revoked = makeFailure(GitHubApiErrorCodes.UNAUTHORIZED, 401);
    const reader = stubReader({
      fetchCheckedCompareDiff: async () => ({ ok: false, error: revoked }),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const read = await span.source.fetchPrDiff(SPAN, makeNeverAbortingSignal());

    expect(read).toEqual({
      ok: false,
      error: { kind: PrSpanFailureKinds.UNAVAILABLE },
    });
    expect(span.readFailure(PrSpanFailureKinds.UNAVAILABLE)).toBe(revoked);
  });

  it("keeps a revoked token over a missing ref when both read unavailable", async () => {
    const missing = makeFailure(GitHubApiErrorCodes.NOT_FOUND, 404);
    const revoked = makeFailure(GitHubApiErrorCodes.UNAUTHORIZED, 401);
    const reader = stubReader({
      fetchMergeBase: async () => ({ ok: false, error: missing }),
      fetchCheckedCompareDiff: async () => ({ ok: false, error: revoked }),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    await span.source.fetchMergeBase(SPAN, makeNeverAbortingSignal());
    await span.source.fetchPrDiff(SPAN, makeNeverAbortingSignal());
    await span.source.fetchMergeBase(SPAN, makeNeverAbortingSignal());

    expect(span.readFailure(PrSpanFailureKinds.UNAVAILABLE)).toBe(revoked);
  });

  it("reads a 406 on a blob as too large", async () => {
    const reader = stubReader({
      fetchRepoFile: async () => ({
        ok: false,
        error: makeFailure(GitHubApiErrorCodes.REQUEST_FAILED, 406),
      }),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const read = await span.source.fetchBlob(BLOB, makeNeverAbortingSignal());

    expect(read).toEqual({
      ok: false,
      error: { kind: PrSpanFailureKinds.TOO_LARGE },
    });
  });

  it("reads a previous head GitHub no longer has as unavailable", async () => {
    const reader = stubReader({
      fetchMergeBase: async () => ({
        ok: false,
        error: makeFailure(GitHubApiErrorCodes.NOT_FOUND, 404),
      }),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const read = await span.source.fetchMergeBase(
      SPAN,
      makeNeverAbortingSignal(),
    );

    expect(read).toMatchObject({
      error: { kind: PrSpanFailureKinds.UNAVAILABLE },
    });
  });

  it("reads a server error as transient", async () => {
    const reader = stubReader({
      fetchMergeBase: async () => ({
        ok: false,
        error: makeFailure(GitHubApiErrorCodes.REQUEST_FAILED, 502),
      }),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const read = await span.source.fetchMergeBase(
      SPAN,
      makeNeverAbortingSignal(),
    );

    expect(read).toMatchObject({
      error: { kind: PrSpanFailureKinds.TRANSIENT },
    });
  });

  it("reads bytes GitHub will not serve as text as an unreadable blob", async () => {
    const reader = stubReader({
      fetchRepoFile: async () => ({
        ok: false,
        error: makeFailure(GitHubApiErrorCodes.NOT_TEXT),
      }),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const read = await span.source.fetchBlob(BLOB, makeNeverAbortingSignal());

    expect(read).toEqual({
      ok: true,
      value: { kind: BlobReadKinds.UNREADABLE },
    });
  });

  it("hands each compare the time left before the deadline", async () => {
    const deadlines: (number | undefined)[] = [];
    const reader = stubReader({
      fetchCheckedCompareDiff: async (span) => {
        deadlines.push(span.deadlineMs);
        return { ok: true, value: "diff" };
      },
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    await span.source.fetchPrDiff(SPAN, makeNeverAbortingSignal());

    expect(deadlines[0]).toBeGreaterThan(0);
    expect(deadlines[0]).toBeLessThanOrEqual(DEADLINE_MS);
  });

  it("rejects a read still running when the deadline aborts", async () => {
    const deadline = new AbortController();
    const reader = stubReader({
      fetchMergeBase: () => new Promise(() => undefined),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const read = span.source.fetchMergeBase(SPAN, deadline.signal);
    deadline.abort(new Error("deadline"));

    await expect(read).rejects.toThrow("deadline");
  });
});

describe("buildApiPrSpanSource reads of many blobs at once", () => {
  it("passes on the texts GitHub proved", async () => {
    const span = buildApiPrSpanSource(stubReader(), Date.now() + DEADLINE_MS);

    const texts = await span.source.fetchBlobTexts?.(
      [BLOB],
      makeNeverAbortingSignal(),
    );

    expect(texts).toEqual(["text"]);
  });

  it("answers no text for a refused call and records no failure", async () => {
    const reader = stubReader({
      fetchRepoFileTexts: async () => ({
        ok: false,
        error: makeFailure(GitHubApiErrorCodes.FORBIDDEN, 403),
      }),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const texts = await span.source.fetchBlobTexts?.(
      [BLOB],
      makeNeverAbortingSignal(),
    );

    expect(texts).toEqual([]);
    expect(span.readFailure(PrSpanFailureKinds.UNAVAILABLE)).toBeUndefined();
  });

  it("rejects at the deadline while the call hangs", async () => {
    const controller = new AbortController();
    const reader = stubReader({
      fetchRepoFileTexts: () => new Promise(() => undefined),
    });
    const span = buildApiPrSpanSource(reader, Date.now() + DEADLINE_MS);

    const read = span.source.fetchBlobTexts?.([BLOB], controller.signal);
    controller.abort(new Error("deadline"));

    await expect(read).rejects.toThrow("deadline");
  });
});
