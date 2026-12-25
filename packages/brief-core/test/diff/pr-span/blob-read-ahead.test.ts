import { describe, expect, it } from "vitest";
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
const BASE_TEXT = makeText(BASE_LINES);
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

const runLineDiff: LineDiffRunner = (input) =>
  Promise.resolve(formatLineDiffPatch(input));

function makePath(index: number): string {
  return `src/file${String(index).padStart(3, "0")}.ts`;
}

function makeHeadText(index: number): string {
  return makeText(replaceLine(BASE_LINES, "b6", [`edit ${index}`]));
}

function makeKey(blob: BlobRef): string {
  return `${blob.ref}:${blob.path}`;
}

/** A push that edits `count` files, over a source that reads single blobs and, given `answer`, many at once. */
function arrangeSpan(count: number, answer?: AnswerTexts) {
  const indexes = Array.from({ length: count }, (_unused, index) => index);
  const blobs: Record<string, string> = {};
  for (const index of indexes) {
    blobs[`head1:${makePath(index)}`] = BASE_TEXT;
    blobs[`head2:${makePath(index)}`] = makeHeadText(index);
  }
  const patches = indexes.map((index) => {
    const head = makeHeadText(index);
    return makeFilePatch({ path: makePath(index), base: BASE_TEXT, head });
  });
  const files = comparePrDiffs(makeDiff([]), makeDiff(patches));

  const requests: BlobRef[][] = [];
  const single = stubSource({ diffs: {}, blobs });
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
  function read(bounds = BOUNDS) {
    const { signal } = new AbortController();
    return readBetweenHeadsFiles(
      source,
      REFS,
      files,
      signal,
      runLineDiff,
      bounds,
    );
  }
  function answerAll(asked: readonly BlobRef[]): BlobTexts {
    return asked.map((blob) => blobs[makeKey(blob)]);
  }
  return { read, requests, singleReads: single.blobCalls, answerAll };
}

function answerFrom(count: number): AnswerTexts {
  const { answerAll } = arrangeSpan(count);
  return (asked) => Promise.resolve(answerAll(asked));
}

function hang(): Promise<never> {
  return new Promise(() => undefined);
}

describe("readBetweenHeadsFiles on a source that reads many blobs at once", () => {
  it("reads 300 files in 6 requests and 24 single reads instead of 600", async () => {
    const batched = arrangeSpan(300, answerFrom(300));
    const plain = arrangeSpan(300);

    const read = await batched.read();

    expect(read).toEqual(await plain.read());
    expect(batched.requests.map((asked) => asked.length)).toEqual([
      96, 96, 96, 96, 96, 96,
    ]);
    expect(batched.singleReads).toHaveLength(24);
    expect(plain.singleReads).toHaveLength(600);
  });

  it("asks for both heads' blobs of the files after the first round", async () => {
    const span = arrangeSpan(24, answerFrom(24));

    await span.read();

    expect(span.requests).toHaveLength(1);
    expect(span.requests[0]?.slice(0, 2)).toEqual([
      { path: makePath(8), ref: "head1", maxBytes: 1_000_000 },
      { path: makePath(8), ref: "head2", maxBytes: 1_000_000 },
    ]);
  });

  it("makes no request for too few files", async () => {
    const span = arrangeSpan(23, answerFrom(23));

    await span.read();

    expect(span.requests).toEqual([]);
    expect(span.singleReads).toHaveLength(46);
  });

  it("reads a blob the request left out on its own", async () => {
    const answerAll = answerFrom(40);
    const span = arrangeSpan(40, async (asked, requestCount) => {
      const texts = await answerAll(asked, requestCount);
      return texts.with(5, undefined);
    });

    const read = await span.read();

    expect(read).toEqual(await arrangeSpan(40).read());
    expect(span.singleReads).toHaveLength(17);
    expect(span.singleReads.at(-1)).toEqual(span.requests[0]?.[5]);
  });
});

describe("readBetweenHeadsFiles when the requests stop paying off", () => {
  it.each([
    ["refused", () => Promise.resolve([])],
    ["left hanging", hang],
  ])("makes no second request once one is %s", async (_name, answer) => {
    const span = arrangeSpan(120, answer);

    const read = await span.read();

    expect(read).toEqual(await arrangeSpan(120).read());
    expect(span.requests).toHaveLength(1);
    expect(span.singleReads).toHaveLength(240);
  });

  it("stops waiting for a later request and reads its files one by one", async () => {
    const answerAll = answerFrom(120);
    const span = arrangeSpan(120, (asked, requestCount) =>
      requestCount === 1 ? answerAll(asked, requestCount) : hang(),
    );

    const read = await span.read();

    expect(read).toEqual(await arrangeSpan(120).read());
    expect(span.requests).toHaveLength(2);
    expect(span.singleReads).toHaveLength(144);
  });

  it("makes no request past a spent text budget", async () => {
    const span = arrangeSpan(120, answerFrom(120));

    await span.read({ ...BOUNDS, maxLines: BASE_LINES.length });

    expect(span.requests).toHaveLength(1);
    expect(span.singleReads).toHaveLength(16);
  });

  it("rejects with the reason a request threw", async () => {
    const span = arrangeSpan(40, () => Promise.reject(new Error("superseded")));

    await expect(span.read()).rejects.toThrow("superseded");
  });
});
