import { DiffSides, PassageKinds } from "types";
import { readBody, countWords, type OutcomeBody } from "./body";
import {
  AnswerFailures,
  type AnswerParse,
  type ParsedOutcome,
  type PassageRequest,
} from "./types";
export {
  COMBINED_PROMPT,
  COMBINED_PROMPT_SHA256,
  COMBINED_FILTER_SHA256,
} from "./consts";

export {
  AnswerFailures,
  type AnswerFailure,
  type PassageRequest,
} from "./types";

const INVALID = { ok: false, error: AnswerFailures.INVALID_ANSWER } as const;
// A single huge word or a long evidence list can still satisfy the prose limit.
const MAX_RESPONSE_CHARS = 65_536;
const MAX_EVIDENCE_ROWS = 256;
const MAX_WORDS = 150;
const FIELD_COUNT = 5;
const IDS = /^([1-9]\d*)(?:\s*[-–]\s*([1-9]\d*))?$/u;

function parseRequest(fields: string[]): PassageRequest | undefined {
  const [kind, side, range = ""] = fields;
  const knownKind =
    kind === PassageKinds.CODE ||
    kind === PassageKinds.TEST ||
    kind === PassageKinds.DOCUMENTATION;
  if (!knownKind) {
    return undefined;
  }
  if (side !== DiffSides.NEW && side !== DiffSides.OLD) {
    return undefined;
  }
  const [, start, end = start] =
    IDS.exec(range.replace(/^`(.+)`$/u, "$1")) ?? [];
  const startId = Number(start);
  const endId = Number(end);
  const valid = Number.isSafeInteger(endId) && startId <= endId;
  return valid ? { kind, side, startId, endId } : undefined;
}

function attachRequests(
  outcome: OutcomeBody,
  rows: string[][],
): ParsedOutcome | undefined {
  let first: PassageRequest | undefined;
  const related: (PassageRequest | undefined)[] = [];
  for (const [id, role, ...fields] of rows) {
    if (id !== outcome.id) {
      continue;
    }
    const request = parseRequest(fields);
    if (role === "related") {
      related.push(request);
      continue;
    }
    if (first || !request) {
      return undefined;
    }
    first = request;
  }
  return first ? { ...outcome, first, related } : undefined;
}

export function parseCombinedAnswer(response: unknown): AnswerParse {
  if (
    typeof response !== "string" ||
    response.length > MAX_RESPONSE_CHARS ||
    !response.isWellFormed()
  ) {
    return INVALID;
  }
  const lines = response
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const boundary = lines.findIndex((line) =>
    /^(?:#+\s*)?(?:Evidence:?|\*\*Evidence(?::\*\*|\*\*:?))$/iu.test(line),
  );
  const body = lines.slice(0, boundary);
  const wordCount = countWords(body.join("\n"));
  if (
    wordCount > MAX_WORDS ||
    boundary < 0 ||
    lines.length - boundary - 1 > MAX_EVIDENCE_ROWS
  ) {
    return INVALID;
  }
  const parsed = readBody(body);
  if (!parsed) {
    return INVALID;
  }

  const rows = lines.slice(boundary + 1).map((line) =>
    line
      .replace(/^- /u, "")
      .split("|")
      .map((cell) => cell.trim()),
  );
  const last = rows.at(-1)?.at(-1);
  if (!last || /[-–]$/u.test(last)) {
    return INVALID;
  }

  const ids = new Set(parsed.outcomes.map((outcome) => outcome.id));
  for (const row of rows) {
    const [id, role] = row;
    const known = id && ids.has(id) && (role === "first" || role === "related");
    if (!known || row.length !== FIELD_COUNT) {
      return INVALID;
    }
  }
  const outcomes: ParsedOutcome[] = [];
  for (const outcome of parsed.outcomes) {
    const resolved = attachRequests(outcome, rows);
    if (!resolved) {
      return INVALID;
    }
    outcomes.push(resolved);
  }
  return { ok: true, value: { lead: parsed.lead, outcomes, wordCount } };
}
