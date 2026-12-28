import { aborted } from "node:util";
import { ExplanationFailureReasons } from "generators/explanation";
import {
  keepsTitle,
  parseExplanationAnswer,
  type AnswerFailure,
  type PassageRequest,
} from "brief-core/explanation-answer";
import {
  MAX_CITED_ROWS,
  readExplanationAnswer,
  type ExplanationSource,
} from "brief-core/explanation-evidence";
import type {
  ExplanationPacket,
  PacketCoverage,
} from "brief-core/explanation-packet";
import {
  DiffSides,
  type ExplanationAnswer,
  type Result,
  type ValueOf,
} from "types";
import type { ExplanationDeps } from "./types";

const MAX_FILE_BYTES = 1_048_576;
const MAX_TOTAL_BYTES = 16_777_216;

/** The file a cited range points at. The evidence reader checks the rows themselves. */
function findFile(packet: ExplanationPacket, request: PassageRequest) {
  const old = request.side === DiffSides.OLD;
  if (request.endId - request.startId >= MAX_CITED_ROWS) {
    return undefined;
  }
  for (let id = request.startId; id <= request.endId; id++) {
    const row = packet.sourceMap.get(id);
    if (!row?.oldLine && !row?.newLine) {
      return undefined;
    }
    const path = old ? row.oldPath : row.newPath;
    if (path && (old ? row.oldLine : row.newLine)) {
      return { path, ref: old ? packet.mergeBaseSha : packet.headSha };
    }
  }
  return undefined;
}

function listFiles(packet: ExplanationPacket, response: string) {
  const parsed = parseExplanationAnswer(response);
  if (!parsed.ok) {
    return parsed;
  }
  const files = new Map<string, Pick<ExplanationSource, "ref" | "path">>();
  const { outcomes, smaller } = parsed.value;
  const requests = [
    ...outcomes.flatMap(({ first, related }) => [first, ...related]),
    ...smaller.map(({ passage }) => passage),
  ];
  for (const request of requests) {
    const file = request && findFile(packet, request);
    if (file) {
      files.set(`${file.ref}:${file.path}`, file);
    }
  }
  return { ok: true, value: files.values() } as const;
}

type EvidenceResult = Result<
  ExplanationAnswer,
  ValueOf<typeof ExplanationFailureReasons> | AnswerFailure
> & { readonly explained?: PacketCoverage };

interface AnswerReplies {
  readonly text: string;
  /** A second reply, wanted only while it explains what the title names. */
  readonly retried: string | undefined;
  /** The first reply's answer, when it is already read. */
  readonly answer: ExplanationAnswer | undefined;
}

/**
 * The second reply's evidence when what it says about the title holds up, else
 * the first reply's. Both reads share the one time limit.
 */
export async function readBestEvidence(
  id: string,
  packet: ExplanationPacket,
  { text, retried, answer }: AnswerReplies,
  deps: ExplanationDeps,
  timeoutMs: number,
): Promise<EvidenceResult> {
  const deadline = Date.now() + timeoutMs;
  if (retried !== undefined) {
    const parsed = parseExplanationAnswer(retried);
    const read = await readEvidence(id, packet, retried, deps, timeoutMs);
    const better =
      parsed.ok &&
      read.ok &&
      keepsTitle(parsed.value, read.value, packet.titleChanges);
    if (better) {
      return read;
    }
  }
  if (answer) {
    return { ok: true, value: answer };
  }
  const left = Math.max(deadline - Date.now(), 0);
  return readEvidence(id, packet, text, deps, left);
}

export async function readEvidence(
  id: string,
  packet: ExplanationPacket,
  response: string,
  deps: ExplanationDeps,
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
      ? ExplanationFailureReasons.TIMEOUT
      : ExplanationFailureReasons.CANCELLED;
    return { ok: false, error };
  }
  return result;
}

async function validateEvidence(
  id: string,
  packet: ExplanationPacket,
  response: string,
  deps: ExplanationDeps,
  signal: AbortSignal,
): Promise<EvidenceResult> {
  const unavailable = {
    ok: false,
    error: ExplanationFailureReasons.UNAVAILABLE,
  } as const;
  const needed = listFiles(packet, response);
  if (!needed.ok) {
    return needed;
  }
  const files: ExplanationSource[] = [];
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
  return readExplanationAnswer({
    packet: packet.packet,
    packetSha256: packet.digest,
    covers: packet.covers,
    base: packet.mergeBaseSha,
    head: packet.headSha,
    files,
    pictures: packet.pictures,
    shortened: packet.shortened,
    type: packet.type,
    response,
  });
}
