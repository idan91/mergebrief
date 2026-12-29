import {
  BLOB_READ_CONCURRENCY,
  MAX_LINE_DIFF_BYTES,
  MIN_READ_AHEAD_FILES,
  MIN_READ_AHEAD_YIELD,
  READ_AHEAD_FILES,
  READ_AHEAD_MAX_CHARS,
} from "../consts";
import {
  BlobReadKinds,
  type BlobRef,
  type LineDiffFile,
  type PrSpanRefs,
  type PrSpanSource,
} from "../types";
import { createBlobRoundTimes } from "./blob-round-times";

export type BlobReader = Pick<PrSpanSource, "fetchBlob">;

/** A blob reader that answers from texts requested ahead, and asks the source for any other blob. */
export interface BlobReadAhead extends BlobReader {
  /** Called before the round of files at `start` is read: requests later files, and may wait for this round's. */
  openRound(start: number): Promise<void>;
}

/** The request in flight, for the files from `start` up to `end`. */
interface PendingBlobTextsRequest {
  readonly start: number;
  readonly end: number;
  readonly answered: Promise<void>;
}

/** The file's blob at the previous head, then at the new one. */
export function listHeadBlobRefs(
  refs: PrSpanRefs,
  file: LineDiffFile,
): readonly [BlobRef, BlobRef] {
  const maxBytes = MAX_LINE_DIFF_BYTES;
  return [
    { path: file.prevPath, ref: refs.prevHead, maxBytes },
    { path: file.path, ref: refs.newHead, maxBytes },
  ];
}

function getBlobKey(blob: BlobRef): string {
  return `${blob.ref}:${blob.path}`;
}

function floorToRounds(files: number): number {
  return Math.floor(files / BLOB_READ_CONCURRENCY) * BLOB_READ_CONCURRENCY;
}

async function waitAtMost(work: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const elapsed = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([work, elapsed]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads the files after the first round ahead, one request at a time, while
 * the rounds go on one blob at a time. A round waits for a request only with
 * time earlier answers saved, so a slow or lost answer adds next to nothing to
 * what single reads take. A failed request says nothing about its blobs: they
 * are read one by one, and the next request asks for half as many files.
 */
export function createBlobReadAhead(
  source: PrSpanSource,
  refs: PrSpanRefs,
  files: readonly LineDiffFile[],
  signal: AbortSignal,
): BlobReadAhead {
  const texts = new Map<string, string>();
  let pending: PendingBlobTextsRequest | undefined;
  let requestedEnd = BLOB_READ_CONCURRENCY;
  let maxFiles = READ_AHEAD_FILES;
  let nextFiles = READ_AHEAD_FILES;
  let lastAnswerMs = 0;
  const roundTimes = createBlobRoundTimes();

  async function readTexts(
    blobs: readonly BlobRef[],
  ): Promise<readonly (string | undefined)[]> {
    try {
      return (await source.fetchBlobTexts?.(blobs, signal)) ?? [];
    } catch {
      // The single reads meet the same fault, or show that only this request had it.
      return [];
    }
  }

  async function requestTexts(asked: readonly LineDiffFile[]): Promise<void> {
    const startedAt = performance.now();
    const blobs = asked.flatMap((file) => listHeadBlobRefs(refs, file));
    const answers = await readTexts(blobs);
    let answered = 0;
    let chars = 0;
    for (const [index, blob] of blobs.entries()) {
      const text = answers[index];
      if (text !== undefined) {
        texts.set(getBlobKey(blob), text);
        answered += 1;
        chars += text.length;
      }
    }

    if (answered < blobs.length * MIN_READ_AHEAD_YIELD) {
      maxFiles = asked.length / 2;
    }
    const blobsPerFile = blobs.length / asked.length;
    const charsPerFile = (chars / Math.max(answered, 1)) * blobsPerFile;
    const affordable = READ_AHEAD_MAX_CHARS / Math.max(charsPerFile, 1);
    nextFiles = floorToRounds(Math.min(maxFiles, affordable));
    lastAnswerMs = performance.now() - startedAt;
    pending = undefined;
  }

  /** Asks for files the single reads will not have reached by the time an answer as slow as the last one is in. */
  function requestNext(start: number): void {
    const singleRoundMs = roundTimes.getSingleRoundMs();
    const leadRounds = Math.max(Math.ceil(lastAnswerMs / singleRoundMs), 1);
    const reached = start + leadRounds * BLOB_READ_CONCURRENCY;
    const next = Math.max(requestedEnd, reached);
    const asked = files.slice(next, next + nextFiles);
    const isSkipped =
      source.fetchBlobTexts === undefined ||
      pending !== undefined ||
      asked.length < MIN_READ_AHEAD_FILES;
    if (isSkipped) {
      return;
    }
    requestedEnd = next + asked.length;
    const answered = requestTexts(asked);
    pending = { start: next, end: requestedEnd, answered };
  }

  /** Waits no longer than the spare time, nor than single reads of the request's files left would take. */
  async function waitForPending(start: number): Promise<void> {
    if (pending === undefined) {
      return;
    }
    if (start < pending.start || start >= pending.end) {
      return;
    }
    const rounds = (pending.end - start) / BLOB_READ_CONCURRENCY;
    const maxWaitMs = roundTimes.getMaxWaitMs(rounds);
    if (maxWaitMs <= 0) {
      return;
    }

    const waitStartedAt = performance.now();
    await waitAtMost(pending.answered, maxWaitMs);
    roundTimes.countWait(performance.now() - waitStartedAt);
  }

  return {
    async openRound(start) {
      roundTimes.closeRound();
      await waitForPending(start);
      requestNext(start);
      roundTimes.startRound();
    },
    async fetchBlob(blob, blobSignal) {
      const key = getBlobKey(blob);
      const content = texts.get(key);
      if (content !== undefined) {
        texts.delete(key);
        roundTimes.countTextUsed();
        return { ok: true, value: { kind: BlobReadKinds.TEXT, content } };
      }
      roundTimes.startSingleRead();
      const read = await source.fetchBlob(blob, blobSignal);
      roundTimes.endSingleRead();
      return read;
    },
  };
}
