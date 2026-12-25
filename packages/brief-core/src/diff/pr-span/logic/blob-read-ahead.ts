import {
  MAX_LINE_DIFF_BYTES,
  MIN_READ_AHEAD_FILES,
  MIN_READ_AHEAD_YIELD,
} from "../consts";
import {
  BlobReadKinds,
  type BlobRef,
  type LineDiffFile,
  type PrSpanRefs,
  type PrSpanSource,
} from "../types";

export type BlobReader = Pick<PrSpanSource, "fetchBlob">;

/** A blob reader that answers from the texts of the last request, and asks the source for any other blob. */
export interface BlobReadAhead extends BlobReader {
  /** Requests the files' blobs and waits for them at most `waitMs`; a later answer still serves. */
  load(files: readonly LineDiffFile[], waitMs: number): Promise<void>;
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
 * Asks for the next files only once the last request has answered most of its
 * blobs, so a source GitHub refuses, throttles or leaves hanging costs the
 * whole span one request and at most one wait.
 */
export function createBlobReadAhead(
  source: PrSpanSource,
  refs: PrSpanRefs,
  signal: AbortSignal,
): BlobReadAhead {
  let texts: ReadonlyMap<string, string> = new Map();
  let isWorthwhile = true;
  let thrown: { readonly reason: unknown } | undefined;

  async function readTexts(files: readonly LineDiffFile[]): Promise<void> {
    const blobs = files.flatMap((file) => listHeadBlobRefs(refs, file));
    const answers = (await source.fetchBlobTexts?.(blobs, signal)) ?? [];
    const loaded = new Map<string, string>();
    for (const [index, blob] of blobs.entries()) {
      const text = answers[index];
      if (text !== undefined) {
        loaded.set(getBlobKey(blob), text);
      }
    }
    texts = loaded;
    isWorthwhile = loaded.size >= blobs.length * MIN_READ_AHEAD_YIELD;
  }

  return {
    async load(files, waitMs) {
      const isSkipped =
        source.fetchBlobTexts === undefined ||
        !isWorthwhile ||
        files.length < MIN_READ_AHEAD_FILES;
      if (isSkipped) {
        return;
      }

      isWorthwhile = false;
      const reading = readTexts(files).catch((reason: unknown) => {
        thrown = { reason };
      });
      if (waitMs > 0) {
        await waitAtMost(reading, waitMs);
      }
    },
    async fetchBlob(blob, blobSignal) {
      if (thrown !== undefined) {
        throw thrown.reason;
      }
      const content = texts.get(getBlobKey(blob));
      if (content === undefined) {
        return source.fetchBlob(blob, blobSignal);
      }
      return { ok: true, value: { kind: BlobReadKinds.TEXT, content } };
    },
  };
}
