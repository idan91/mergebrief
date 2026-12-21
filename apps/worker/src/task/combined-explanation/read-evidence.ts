import { aborted } from "node:util";
import { CombinedFailureReasons } from "generators/combined";
import {
  parseCombinedAnswer,
  type PassageRequest,
} from "brief-core/combined-answer";
import {
  EvidenceFailures,
  readCombinedAnswer,
  type CombinedSource,
} from "brief-core/combined-evidence";
import type { CombinedPacket } from "brief-core/combined-packet";
import {
  DiffSides,
  type CombinedAnswer,
  type Result,
  type ValueOf,
} from "types";
import type { CombinedExplanationDeps, ValidationFailure } from "./types";

const MAX_FILE_BYTES = 1_048_576;
const MAX_TOTAL_BYTES = 16_777_216;
const MAX_FILES = 256;
const MAX_SPLIT_ROWS = 13;

function findFile(packet: CombinedPacket, request: PassageRequest) {
  const { startId, endId, side } = request;
  const length = endId - startId + 1;
  if (length > MAX_SPLIT_ROWS) {
    return undefined;
  }
  const first = packet.sourceMap.get(startId);
  if (!first) {
    return undefined;
  }
  const old = side === DiffSides.OLD;
  const path = old ? first.oldPath : first.newPath;
  for (let id = startId; id <= endId; id++) {
    const row = packet.sourceMap.get(id);
    if (!row || row.hunk !== first.hunk) {
      return undefined;
    }
    const matches = old
      ? row.oldLine && row.oldPath === path
      : row.newLine && row.newPath === path;
    if (!matches) {
      return undefined;
    }
  }
  return { path, ref: old ? packet.mergeBaseSha : packet.headSha };
}

function listFiles(packet: CombinedPacket, response: string) {
  const parsed = parseCombinedAnswer(response);
  if (!parsed.ok) {
    return parsed;
  }
  const files = new Map<string, Pick<CombinedSource, "ref" | "path">>();
  for (const outcome of parsed.value.outcomes) {
    for (const request of [outcome.first, ...outcome.related]) {
      const file = request && findFile(packet, request);
      if (file) {
        files.set(`${file.ref}:${file.path}`, file);
      } else if (request === outcome.first) {
        return { ok: false, error: EvidenceFailures.INVALID_FIRST } as const;
      }
    }
  }
  return files.size <= MAX_FILES
    ? ({ ok: true, value: files.values() } as const)
    : ({ ok: false, error: EvidenceFailures.INVALID_PACKET } as const);
}

type EvidenceResult = Result<
  CombinedAnswer,
  ValueOf<typeof CombinedFailureReasons> | ValidationFailure
>;

export async function readEvidence(
  id: string,
  packet: CombinedPacket,
  response: string,
  deps: CombinedExplanationDeps,
  timeoutMs: number,
): Promise<EvidenceResult> {
  const deadline = AbortSignal.timeout(timeoutMs);
  const signal = deps.signal
    ? AbortSignal.any([deps.signal, deadline])
    : deadline;
  const pending = validateEvidence(id, packet, response, deps, signal);
  const result = await Promise.race([pending, aborted(signal, deps)]);
  if (!result || signal.aborted) {
    const error = deadline.aborted
      ? CombinedFailureReasons.TIMEOUT
      : CombinedFailureReasons.CANCELLED;
    return { ok: false, error };
  }
  return result;
}

async function validateEvidence(
  id: string,
  packet: CombinedPacket,
  response: string,
  deps: CombinedExplanationDeps,
  signal: AbortSignal,
): Promise<EvidenceResult> {
  const unavailable = {
    ok: false,
    error: CombinedFailureReasons.UNAVAILABLE,
  } as const;
  const needed = listFiles(packet, response);
  if (!needed.ok) {
    return needed;
  }
  const files: CombinedSource[] = [];
  let remaining = MAX_TOTAL_BYTES;
  for (const file of needed.value) {
    const maxBytes = Math.min(remaining, MAX_FILE_BYTES);
    if (signal.aborted || maxBytes === 0) {
      return unavailable;
    }
    // The next byte ceiling depends on the previous read.
    const read = await deps.readFile(id, { ...file, maxBytes, signal });
    if (!read.ok || signal.aborted) {
      return unavailable;
    }
    const text = read.value;
    if (text === undefined) {
      continue;
    }
    const bytes = Buffer.byteLength(text);
    if (bytes > maxBytes) {
      return unavailable;
    }
    remaining -= bytes;
    files.push({ ...file, text });
  }
  return readCombinedAnswer({
    packet: packet.packet,
    packetSha256: packet.digest,
    base: packet.mergeBaseSha,
    head: packet.headSha,
    files,
    response,
  });
}
