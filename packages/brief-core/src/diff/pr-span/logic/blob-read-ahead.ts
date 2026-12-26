import {
  BLOB_READ_CONCURRENCY,
  MAX_LINE_DIFF_BYTES,
  MIN_READ_AHEAD_FILES,
  MIN_READ_AHEAD_YIELD,
  READ_AHEAD_FILES,
  READ_AHEAD_MAX_CHARS,
  READ_AHEAD_UNPROVEN_WAIT_MS,
} from "../consts";
import {
  BlobReadKinds,
  type BlobRef,
  type LineDiffFile,
  type PrSpanRefs,
  type PrSpanSource,
} from "../types";

export type BlobReader = Pick<PrSpanSource, "fetchBlob">;

/** A blob reader that answers from texts requested ahead, and asks the source for any other blob. */
export interface BlobReadAhead extends BlobReader {
  /** Called before the round of files at `start` is read: requests later files, and may wait for this round's. */
  openRound(start: number): Promise<void>;
}

/** The request in flight, for the files from `start` up to `end`. */
interface PendingRequest {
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
  let pending: PendingRequest | undefined;
  let requestedEnd = BLOB_READ_CONCURRENCY;
  let maxFiles = READ_AHEAD_FILES;
  let nextFiles = READ_AHEAD_FILES;
  let lastAnswerMs = 0;
  let roundStartedAt = 0;
  let lastReadAt = 0;
  let textsUsed = 0;
  let singleReads = 0;
  let savedRounds = 0;
  let singleRounds = 0;
  let waitedMs = 0;
  // The fastest round of single reads so far: one slow round must not overstate what an answer saves.
  let singleRoundMs = Infinity;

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

  /** The time answers saved, less the waits. One round of single reads may be a slow one, so it earns little. */
  function countSpareMs(): number {
    const savedMs = savedRounds === 0 ? 0 : savedRounds * singleRoundMs;
    if (singleRounds > 1) {
      return savedMs - waitedMs;
    }
    return Math.min(savedMs, READ_AHEAD_UNPROVEN_WAIT_MS) - waitedMs;
  }

  /** Waits no longer than the spare time, nor than single reads of the request's files left would take. */
  async function waitForPending(start: number): Promise<void> {
    const spareMs = countSpareMs();
    if (pending === undefined || spareMs <= 0) {
      return;
    }
    if (start < pending.start || start >= pending.end) {
      return;
    }
    const rounds = (pending.end - start) / BLOB_READ_CONCURRENCY;
    const waitStartedAt = performance.now();
    await waitAtMost(
      pending.answered,
      Math.min(spareMs, rounds * singleRoundMs),
    );
    waitedMs += performance.now() - waitStartedAt;
  }

  function closeRound(): void {
    if (textsUsed === 0 && singleReads > 0) {
      const roundMs = Math.max(lastReadAt - roundStartedAt, 1);
      singleRoundMs = Math.min(singleRoundMs, roundMs);
      singleRounds += 1;
    }
    if (singleReads === 0 && textsUsed > 0) {
      savedRounds += 1;
    }
    textsUsed = 0;
    singleReads = 0;
  }

  return {
    async openRound(start) {
      closeRound();
      await waitForPending(start);
      requestNext(start);
      roundStartedAt = performance.now();
    },
    async fetchBlob(blob, blobSignal) {
      const key = getBlobKey(blob);
      const content = texts.get(key);
      if (content !== undefined) {
        texts.delete(key);
        textsUsed += 1;
        return { ok: true, value: { kind: BlobReadKinds.TEXT, content } };
      }
      singleReads += 1;
      const read = await source.fetchBlob(blob, blobSignal);
      lastReadAt = performance.now();
      return read;
    },
  };
}
