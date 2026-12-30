import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatLineDiffPatch,
  type BlobRef,
  type LineDiffRunner,
  type PrSpanRefs,
  type PrSpanSource,
} from "../../../src/diff/pr-span";
import {
  SPAN_LINE_DIFF_MAX_CHARS,
  SPAN_LINE_DIFF_MAX_LINES,
  SPAN_LINE_DIFF_MAX_WORK,
} from "../../../src/diff/pr-span/consts";
import { comparePrDiffs } from "../../../src/diff/pr-span/logic/compare-patches";
import { readBetweenHeadsFiles } from "../../../src/diff/pr-span/logic/read-blobs";
import {
  makeBaseLines,
  makeDiff,
  makeFilePatch,
  makeText,
  replaceLine,
  stubSource,
} from "./helpers";

const REFS: PrSpanRefs = {
  prevBase: "base1",
  prevHead: "head1",
  newBase: "base1",
  newHead: "head2",
};
const BASE_LINES = makeBaseLines(12);
const BOUNDS = {
  maxLines: SPAN_LINE_DIFF_MAX_LINES,
  maxChars: SPAN_LINE_DIFF_MAX_CHARS,
  maxWork: SPAN_LINE_DIFF_MAX_WORK,
};

type BlobTexts = readonly (string | undefined)[];
type AnswerTexts = (
  blobs: readonly BlobRef[],
  requestCount: number,
) => Promise<BlobTexts>;

/** How long a single read takes, so a round of them. */
const SINGLE_READ_MS = 300;
const HANGING_MS = 3_600_000;

const runLineDiff: LineDiffRunner = (input) =>
  Promise.resolve(formatLineDiffPatch(input));

function makePath(index: number): string {
  return `src/file${String(index).padStart(3, "0")}.ts`;
}

function makeKey(blob: BlobRef): string {
  return `${blob.ref}:${blob.path}`;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** A push that edits `count` files of `lines` lines, over a source that reads single blobs and, given `answer`, many at once. */
function arrangeSpan(
  count: number,
  answer?: AnswerTexts,
  lines = 12,
  firstRoundMs = SINGLE_READ_MS,
) {
  const baseLines = makeBaseLines(lines);
  const baseText = makeText(baseLines);
  const indexes = Array.from({ length: count }, (_unused, index) => index);
  const blobs: Record<string, string> = {};
  const patches = indexes.map((index) => {
    const path = makePath(index);
    const head = makeText(replaceLine(baseLines, "b6", [`edit ${index}`]));
    blobs[`head1:${path}`] = baseText;
    blobs[`head2:${path}`] = head;
    return makeFilePatch({ path, base: baseText, head });
  });
  const files = comparePrDiffs(makeDiff([]), makeDiff(patches));

  const requests: BlobRef[][] = [];
  const stub = stubSource({ diffs: {}, blobs });
  const single: PrSpanSource = {
    ...stub,
    async fetchBlob(blob, signal) {
      const isFirstRound = stub.blobCalls.length < 16;
      await waitMs(isFirstRound ? firstRoundMs : SINGLE_READ_MS);
      return stub.fetchBlob(blob, signal);
    },
  };
  const source: PrSpanSource =
    answer === undefined
      ? single
      : {
          ...single,
          fetchBlobTexts(asked) {
            requests.push([...asked]);
            return answer(asked, requests.length);
          },
        };

  async function read(bounds = BOUNDS) {
    const { signal } = new AbortController();
    const startedAt = performance.now();
    let elapsedMs = 0;
    const reading = readBetweenHeadsFiles(
      source,
      REFS,
      files,
      signal,
      runLineDiff,
      bounds,
    ).finally(() => {
      elapsedMs = performance.now() - startedAt;
    });
    reading.catch(() => undefined);
    await vi.runAllTimersAsync();
    return { result: await reading, elapsedMs };
  }
  return { read, blobs, requests, singleReads: stub.blobCalls };
}

/** Every blob's text, `ms` after it was asked for. */
function answerAfter(ms: number, count = 300, lines = 12): AnswerTexts {
  const { blobs } = arrangeSpan(count, undefined, lines);
  return async (asked) => {
    await waitMs(ms);
    return asked.map((blob) => blobs[makeKey(blob)]);
  };
}

function countAsked(requests: readonly BlobRef[][]): number[] {
  return requests.map((asked) => asked.length);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("readBetweenHeadsFiles on a source that reads many blobs at once", () => {
  it("reads 300 files in 6 requests and 24 single reads instead of 600", async () => {
    const batched = arrangeSpan(300, answerAfter(150));
    const plain = arrangeSpan(300);

    const read = await batched.read();

    expect(read.result).toEqual((await plain.read()).result);
    expect(countAsked(batched.requests)).toEqual([96, 96, 96, 96, 96, 96]);
    expect(batched.singleReads).toHaveLength(24);
    expect(plain.singleReads).toHaveLength(600);
  });

  it("asks for both heads' blobs of the files after the first round", async () => {
    const span = arrangeSpan(24, answerAfter(150));

    await span.read();

    expect(span.requests).toHaveLength(1);
    expect(span.requests[0]?.slice(0, 2)).toEqual([
      { path: makePath(8), ref: "head1", maxBytes: 1_000_000 },
      { path: makePath(8), ref: "head2", maxBytes: 1_000_000 },
    ]);
  });

  it("makes no request for too few files", async () => {
    const span = arrangeSpan(23, answerAfter(150));

    await span.read();

    expect(span.requests).toEqual([]);
    expect(span.singleReads).toHaveLength(46);
  });

  it("reads a blob the request left out on its own", async () => {
    const answerAll = answerAfter(150);
    const span = arrangeSpan(24, async (asked, requestCount) => {
      const texts = await answerAll(asked, requestCount);
      return texts.with(5, undefined);
    });

    const read = await span.read();

    expect(read.result).toEqual((await arrangeSpan(24).read()).result);
    expect(span.singleReads).toHaveLength(17);
    expect(span.singleReads.at(-1)).toEqual(span.requests[0]?.[5]);
  });

  it("asks for fewer files once their texts prove long", async () => {
    const lines = 30_000;
    const span = arrangeSpan(120, answerAfter(150, 120, lines), lines);

    await span.read();

    const chars = makeText(makeBaseLines(lines)).length;
    const [first, second = 0] = countAsked(span.requests);
    expect(first).toBe(96);
    expect(second).toBeLessThan(96);
    expect(second * chars).toBeLessThanOrEqual(8_000_000);
  });
});

describe("readBetweenHeadsFiles when the requests answer late or badly", () => {
  it.each([50, 300, 500, 1_000, 2_000, 3_000, 4_000, 9_000, HANGING_MS])(
    "is never later than single reads when a request takes %i ms",
    async (ms) => {
      for (const count of [24, 50, 108, 300]) {
        const plain = await arrangeSpan(count).read();
        const read = await arrangeSpan(count, answerAfter(ms)).read();

        expect(read.result).toEqual(plain.result);
        expect(read.elapsedMs).toBeLessThanOrEqual(plain.elapsedMs);
      }
    },
  );

  it.each([1_000, 2_000, 3_000, 4_000, 9_000])(
    "is never later after a slow first round when a request takes %i ms",
    async (ms) => {
      const plain = await arrangeSpan(300, undefined, 12, 1_500).read();
      const read = await arrangeSpan(300, answerAfter(ms), 12, 1_500).read();

      expect(read.result).toEqual(plain.result);
      expect(read.elapsedMs).toBeLessThanOrEqual(plain.elapsedMs);
    },
  );

  it.each([150, 500, 1_000])(
    "loses at most 0.3 s when %i ms answers after a slow round then hang",
    async (ms) => {
      const answerAll = answerAfter(ms);
      const answer: AnswerTexts = async (asked, requestCount) => {
        if (requestCount === 2) {
          await waitMs(HANGING_MS);
        }
        return answerAll(asked, requestCount);
      };

      const plain = await arrangeSpan(300, undefined, 12, 1_500).read();
      const read = await arrangeSpan(300, answer, 12, 1_500).read();

      expect(read.result).toEqual(plain.result);
      expect(read.elapsedMs - plain.elapsedMs).toBeLessThanOrEqual(300);
    },
  );

  it.each([2, 3, 5])(
    "is never later than single reads when request %i hangs",
    async (hanging) => {
      const answerAll = answerAfter(150);
      const span = arrangeSpan(300, async (asked, requestCount) => {
        if (requestCount === hanging) {
          await waitMs(HANGING_MS);
        }
        return answerAll(asked, requestCount);
      });

      const plain = await arrangeSpan(300).read();
      const read = await span.read();

      expect(read.result).toEqual(plain.result);
      expect(read.elapsedMs).toBeLessThanOrEqual(plain.elapsedMs);
      expect(span.requests).toHaveLength(hanging);
    },
  );

  it.each([
    ["is refused", () => Promise.resolve([])],
    ["throws", () => Promise.reject(new Error("socket closed"))],
  ])(
    "makes one smaller request, then none, when each %s",
    async (_name, answer) => {
      const span = arrangeSpan(120, answer);

      const plain = await arrangeSpan(120).read();
      const read = await span.read();

      expect(read).toEqual(plain);
      expect(countAsked(span.requests)).toEqual([96, 48]);
      expect(span.singleReads).toHaveLength(240);
    },
  );

  it("asks for half as many files after a failure and goes on", async () => {
    const answerAll = answerAfter(150);
    const span = arrangeSpan(300, (asked, requestCount) =>
      asked.length > 48 ? Promise.resolve([]) : answerAll(asked, requestCount),
    );

    const read = await span.read();

    expect(read.result).toEqual((await arrangeSpan(300).read()).result);
    const [first, ...later] = countAsked(span.requests);
    expect(first).toBe(96);
    expect(later.length).toBeGreaterThan(3);
    expect(Math.max(...later)).toBe(48);
  });

  it("gives up after three requests when only the first answers", async () => {
    const answerAll = answerAfter(150);
    const span = arrangeSpan(300, (asked, requestCount) =>
      requestCount === 1 ? answerAll(asked, requestCount) : Promise.resolve([]),
    );

    await span.read();

    expect(countAsked(span.requests)).toEqual([96, 96, 48]);
  });

  it("asks past the single reads' reach when requests are slow", async () => {
    const span = arrangeSpan(300, answerAfter(4_000));

    const plain = await arrangeSpan(300).read();
    const read = await span.read();

    expect(span.singleReads.length).toBeLessThan(600);
    expect(read.elapsedMs).toBeLessThan(plain.elapsedMs);
  });

  it("makes no request past a spent text budget", async () => {
    const span = arrangeSpan(120, answerAfter(150));

    await span.read({ ...BOUNDS, maxLines: BASE_LINES.length });

    expect(span.requests).toHaveLength(1);
    expect(span.singleReads).toHaveLength(16);
  });
});
