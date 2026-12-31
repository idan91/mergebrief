import {
  sanitizeUntrustedDiff,
  sanitizeUntrustedDiffLine,
  sanitizeUntrustedLine,
} from "./untrusted-text";
import type { RevisionCaller } from "./revision-callers";
import { z } from "zod/v4";
import {
  RevisionEffectsSchema,
  MAX_REVISION_EFFECTS,
  MAX_EFFECT_SUPPORT,
  MAX_COMPARISON_ROWS,
  type RevisionEffect,
} from "../types";
import type { ChunkLayoutSource } from "../diff/chunk-layout/types";
import type { FileDiff } from "../diff/file-diff";
import { parsePatchPaths } from "../diff/chunk-layout/logic/header-paths";
import { isAddedRow, isRemovedRow, parsePatchRows } from "../diff/patch-rows";

export const MAX_REVISION_QUOTE_LENGTH = 180;
const MAX_REVISION_LINE_OFFSET = 2;
const EffectFields = RevisionEffectsSchema.element.shape;
const ProposedSupportSchema = EffectFields.support.element.extend({
  quote: z.string().trim().min(1).max(MAX_REVISION_QUOTE_LENGTH),
});
export const ProposedEffectSchema = z.strictObject({
  caller: z.number().int().positive().optional(),
  text: EffectFields.text,
  support: z.array(ProposedSupportSchema).min(1).max(MAX_EFFECT_SUPPORT),
  rows: z
    .array(
      EffectFields.rows.unwrap().element.extend({
        condition: ProposedSupportSchema.shape.quote,
        before: ProposedSupportSchema.shape.quote,
        after: ProposedSupportSchema.shape.quote,
      }),
    )
    .min(1)
    .max(MAX_COMPARISON_ROWS)
    .optional(),
});

type RevisionProposal = z.infer<typeof ProposedEffectSchema>;
type RevisionReference = z.infer<typeof ProposedSupportSchema>;
interface RevisionEvidence {
  callers?: readonly RevisionCaller[];
  unpairableFiles: readonly string[] | undefined;
  endpoints?: readonly FileDiff[] | undefined;
  files: readonly FileDiff[];
  original: readonly ChunkLayoutSource[];
  surviving: readonly ChunkLayoutSource[];
  lead: string;
  cleanText?: (text: string) => string;
  proposals: readonly unknown[];
}

function parseRevisionPatch({ patch }: FileDiff) {
  const safe = sanitizeUntrustedDiff(patch);
  const rows = parsePatchRows(safe);
  const altered = safe !== patch;
  return {
    paths: parsePatchPaths(patch),
    rows,
    original: altered ? parsePatchRows(patch) : rows,
    source: altered ? patch.split("\n") : undefined,
  };
}

type RevisionPatch = ReturnType<typeof parseRevisionPatch>;

function indexRevisionPatches(files: readonly FileDiff[]) {
  const unambiguous = new Map<string, FileDiff>();
  const owners = new Map<string, FileDiff>();
  const collisions = new Set<string>();
  for (const file of files) {
    const spellings = new Set([
      file.file,
      sanitizeUntrustedDiffLine(file.file),
      sanitizeUntrustedLine(file.file),
    ]);
    for (const shown of spellings) {
      const owner = owners.get(shown);
      if (owner) {
        collisions.add(owner.file);
        collisions.add(file.file);
      }
      owners.set(shown, file);
    }
    unambiguous.set(file.file, file);
  }
  for (const path of collisions) {
    unambiguous.delete(path);
  }
  const parsed = new Map<string, RevisionPatch>();
  return (path: string) => {
    const file = unambiguous.get(path);
    if (!file) {
      return undefined;
    }
    let entry = parsed.get(path);
    if (!entry) {
      entry = parseRevisionPatch(file);
      parsed.set(path, entry);
    }
    return entry;
  };
}

type RevisionPatches = ReturnType<typeof indexRevisionPatches>;
interface IndexedRevisionEvidence extends Omit<
  RevisionEvidence,
  "files" | "endpoints"
> {
  files: RevisionPatches;
  endpoints: RevisionPatches | undefined;
}

interface FittedRevision {
  rejected: string[];
  lead: string;
  effects?: RevisionEffect[];
}

function findOwner(
  chunks: readonly ChunkLayoutSource[],
  ref: RevisionReference,
): ChunkLayoutSource | undefined {
  const owners = chunks.filter((chunk) => chunk.id === ref.chunkId);
  const [owner] = owners;
  if (!owner || owners.length !== 1) {
    return undefined;
  }
  const ranges = ref.side === "new" ? owner.addedRanges : owner.removedRanges;
  return ranges.some(
    (range) => range.start <= ref.line && ref.line <= range.end,
  )
    ? owner
    : undefined;
}

function resolveReference(
  input: IndexedRevisionEvidence,
  ref: RevisionReference,
): RevisionReference | undefined {
  const original = findOwner(input.original, ref);
  const fitted = findOwner(input.surviving, ref);
  const sameFile = original && fitted && original.file === fitted.file;
  if (!sameFile) {
    return undefined;
  }
  const unreliable =
    input.unpairableFiles?.includes(original.file) ||
    (ref.side === "old" && !input.unpairableFiles);
  if (unreliable) {
    return undefined;
  }

  const location = resolvePatchReference(input.files, original.file, ref);
  if (!location) {
    return undefined;
  }
  const { line } = location;
  if (input.endpoints) {
    const endpoint = resolvePatchReference(input.endpoints, original.file, ref);
    const agrees =
      endpoint && endpoint.line === line && endpoint.pre === location.pre;
    if (!agrees) {
      return undefined;
    }
  }
  if (line === ref.line) {
    return ref;
  }
  const corrected = { ...ref, line };
  const retained =
    findOwner(input.original, corrected) === original &&
    findOwner(input.surviving, corrected) === fitted;
  return retained ? corrected : undefined;
}

function resolvePatchReference(
  patches: RevisionPatches,
  path: string,
  ref: RevisionReference,
) {
  const file = patches(path);
  if (!file || file.paths?.post !== path) {
    return undefined;
  }
  const { paths, rows } = file;
  const changed = ref.side === "old" ? isRemovedRow : isAddedRow;
  const side = ref.side === "old" ? "oldLine" : "newLine";
  const cited = rows.filter((row) => row[side] === ref.line && changed(row));
  const [reported] = cited;
  if (!reported || cited.length !== 1) {
    return undefined;
  }
  if (reported.content.trim() === ref.quote) {
    return { line: ref.line, pre: paths.pre };
  }

  const matches = rows.filter(
    (row) => changed(row) && row.content.trim() === ref.quote,
  );
  const [match] = matches;
  if (!match || matches.length !== 1) {
    return undefined;
  }
  const line = match[side];
  const nearby =
    line !== undefined && Math.abs(line - ref.line) <= MAX_REVISION_LINE_OFFSET;
  const unique = rows.filter((row) => row[side] === line).length === 1;
  const eligible = nearby && unique && match.hunk === reported.hunk;
  if (!eligible) {
    return undefined;
  }
  if (file.source) {
    const source = file.source[match.patchLine];
    if (source?.slice(1) !== match.content) {
      return undefined;
    }
  }
  return { line, pre: paths.pre };
}

function readValueContext(
  source: string,
  value: string,
  condition: string,
): string | undefined {
  const assignment =
    /^(?:(?:export\s+)?(?:const|let|var)\s+)?([a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*)\s*=\s*/.exec(
      source,
    );
  if (
    !assignment ||
    !/^(?:[+-]?\d(?:_?\d)*(?:\.\d(?:_?\d)*)?|true|false|null|"[^"\\]*"|'[^'\\]*')$/.test(
      value,
    )
  ) {
    return undefined;
  }
  const [prefix, name] = assignment;
  const label = name
    ?.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_.-]+/g, " ");
  if (
    !name ||
    (condition !== name && condition.toLowerCase() !== label?.toLowerCase())
  ) {
    return undefined;
  }
  const rest = source.slice(prefix.length);
  const suffix = rest.slice(value.length);
  const complete = rest.startsWith(value) && /^[ \t]*[,;]$/.test(suffix);
  if (!complete) {
    return undefined;
  }
  const declaration = prefix.slice(0, prefix.indexOf("=")).trim().split(/\s+/);
  return JSON.stringify([declaration, suffix.trim()]);
}

function isStandaloneComment(content: string): boolean {
  const line = content.trim();
  if (/[\r\n\u2028\u2029]/.test(line)) {
    return false;
  }
  return (
    line.startsWith("//") ||
    (line.startsWith("/*") && line.indexOf("*/", 2) === line.length - 2)
  );
}

function classifyReplacement(
  input: IndexedRevisionEvidence,
  before: RevisionReference,
  after: RevisionReference,
): "isolated" | "annotated" | undefined {
  const owner = findOwner(input.original, before);
  const file = owner && input.files(owner.file);
  if (!file) {
    return undefined;
  }
  const rows = file.original;
  const index = rows.findIndex(
    (row) => isRemovedRow(row) && row.oldLine === before.line,
  );
  const removed = rows[index];
  let addedIndex = index + 1;
  let added = rows[addedIndex];
  while (
    added &&
    isAddedRow(added) &&
    added.hunk === removed?.hunk &&
    isStandaloneComment(added.content)
  ) {
    addedIndex += 1;
    added = rows[addedIndex];
  }
  if (
    !removed ||
    !added ||
    !isAddedRow(added) ||
    removed.content.trim() !== before.quote ||
    added.content.trim() !== after.quote ||
    added.newLine !== after.line ||
    added.hunk !== removed.hunk
  ) {
    return undefined;
  }
  const isolated = [rows[index - 1], rows[addedIndex + 1]].every(
    (row) =>
      !row ||
      row.hunk !== removed.hunk ||
      (!isAddedRow(row) && !isRemovedRow(row)),
  );
  if (!isolated) {
    return undefined;
  }
  return addedIndex === index + 1 ? "isolated" : "annotated";
}

// A missing prefix can hide a block comment, template or continued string.
function hasAssignmentContext(
  file: RevisionPatch,
  ref: RevisionReference,
): boolean {
  const paths = file.paths;
  const path = ref.side === "old" ? paths?.pre : paths?.post;
  const source =
    path && /\.[cm]?[jt]s$/.test(path) && !/\.d\.[cm]?ts$/.test(path);
  if (!source) {
    return false;
  }
  let expected = 1;
  for (const row of file.original) {
    const line = ref.side === "old" ? row.oldLine : row.newLine;
    if (line === undefined) {
      continue;
    }
    if (line !== expected) {
      return false;
    }
    if (line === ref.line) {
      return row.content.trim() === ref.quote;
    }
    const ambiguous = /\/\*|`|\\\s*$/.test(row.content);
    if (ambiguous) {
      return false;
    }
    expected += 1;
  }
  return false;
}

function fitComparisonRows(
  input: IndexedRevisionEvidence,
  proposal: RevisionProposal,
  pairedLines: Set<string>,
): RevisionEffect["rows"] {
  const rows: NonNullable<RevisionEffect["rows"]> = [];
  for (const row of proposal.rows ?? []) {
    if (row.before === row.after) {
      return undefined;
    }
    const old = proposal.support.filter(
      (ref) =>
        ref.side === "old" &&
        readValueContext(ref.quote, row.before, row.condition) !== undefined,
    );
    const current = proposal.support.filter(
      (ref) =>
        ref.side === "new" &&
        readValueContext(ref.quote, row.after, row.condition) !== undefined,
    );
    const [before] = old;
    const [after] = current;
    const unique = old.length === 1 && current.length === 1;
    if (!unique || !before || !after || before.chunkId !== after.chunkId) {
      return undefined;
    }
    const context = readValueContext(before.quote, row.before, row.condition);
    const paired = classifyReplacement(input, before, after);
    const sameContext =
      context === readValueContext(after.quote, row.after, row.condition);
    const owner = findOwner(input.original, before);
    const key = JSON.stringify([owner?.file, before.line, after.line]);
    if (!paired || !sameContext || pairedLines.has(key)) {
      return undefined;
    }
    pairedLines.add(key);
    const sources = input.endpoints
      ? [input.files, input.endpoints]
      : [input.files];
    const complete = sources.every((files) => {
      const file = owner && files(owner.file);
      const matched =
        file &&
        hasAssignmentContext(file, before) &&
        hasAssignmentContext(file, after);
      return matched;
    });
    if (complete && paired === "isolated") {
      rows.push(row);
    }
  }
  return rows;
}

function matchesCaller(
  input: IndexedRevisionEvidence,
  caller: RevisionCaller,
  refs: RevisionReference[],
): boolean {
  const bound = refs.filter(
    (ref) => findOwner(input.original, ref)?.file === caller.source,
  );
  const old = bound.some(
    (ref) => ref.side === "old" && ref.line === caller.oldLine,
  );
  const current = bound.some(
    (ref) => ref.side === "new" && ref.line === caller.newLine,
  );
  return old && current;
}

function fitEffect(
  input: IndexedRevisionEvidence,
  raw: unknown,
  first: boolean,
  pairedLines: Set<string>,
): RevisionEffect | undefined {
  const parsed = ProposedEffectSchema.safeParse(raw);
  if (!parsed.success) {
    return undefined;
  }
  if (first !== (parsed.data.text === undefined)) {
    return undefined;
  }
  const support: RevisionReference[] = [];
  for (const ref of parsed.data.support) {
    const resolved = resolveReference(input, ref);
    if (!resolved) {
      return undefined;
    }
    support.push(resolved);
  }
  const proposal = { ...parsed.data, support };
  const effect: RevisionEffect = {
    support: proposal.support.map(({ chunkId, side, line }) => ({
      chunkId,
      side,
      line,
    })),
  };
  if (proposal.caller !== undefined) {
    const caller = input.callers?.[proposal.caller - 1];
    if (!caller || !matchesCaller(input, caller, proposal.support)) {
      return undefined;
    }
    effect.related = {
      file: caller.file,
      importLine: caller.importLine,
      line: caller.line,
    };
  }
  const proposedPairs = new Set(pairedLines);
  const rows = fitComparisonRows(input, proposal, proposedPairs);
  if (!rows) {
    return undefined;
  }
  for (const pair of proposedPairs) {
    pairedLines.add(pair);
  }
  const display = EffectFields.rows.safeParse(rows);
  if (display.success && display.data) {
    effect.rows = display.data;
  }
  if (proposal.text !== undefined) {
    effect.text = proposal.text;
  }
  return effect;
}

export function fitRevisionEffects(input: RevisionEvidence): FittedRevision {
  const rejected: string[] = [];
  if (input.proposals.length === 0) {
    return { lead: input.lead, rejected };
  }
  const indexed = {
    ...input,
    files: indexRevisionPatches(input.files),
    endpoints: input.endpoints && indexRevisionPatches(input.endpoints),
  };
  const effects: RevisionEffect[] = [];
  const pairedLines = new Set<string>();
  let lead = input.lead;
  for (const [index, raw] of input.proposals
    .slice(0, MAX_REVISION_EFFECTS)
    .entries()) {
    const effect = fitEffect(indexed, raw, index === 0, pairedLines);
    if (!effect) {
      if (index === 0) {
        rejected.push(input.lead);
      }
      const claim = z.object({ text: z.string() }).safeParse(raw);
      if (claim.success) {
        rejected.push(claim.data.text);
      }
      continue;
    }
    const text = effect.text ?? input.lead;
    if (input.cleanText) {
      const clean = input.cleanText(text);
      if (!/[\p{L}\p{N}]/u.test(clean)) {
        rejected.push(text);
        continue;
      }
      if (effect.text === undefined) {
        lead = clean;
      } else {
        effect.text = clean;
      }
    }
    effects.push(effect);
  }
  if (input.cleanText) {
    const cleaned = rejected.map(input.cleanText);
    rejected.push(...cleaned);
  }
  const claims = collectRejectedClaims(rejected);
  const surviving = effects.filter(
    (effect) => !repeatsClaim(effect.text ?? lead, claims),
  );
  const [first] = surviving;
  if (first?.text !== undefined) {
    lead = first.text;
    delete first.text;
  }
  if (!surviving.length) {
    return { lead: "", rejected };
  }
  return { lead, effects: surviving, rejected };
}

function normalizeClaim(value: string): string {
  return value.replace(/\s+/gu, " ").trim();
}

function collectRejectedClaims(rejected: readonly string[]) {
  const sentences = rejected.flatMap((text) => text.split(/(?<=[.!?])\s+/u));
  return sentences.map(normalizeClaim).filter(Boolean);
}

const CLAIM_BOUNDARY = /[\s\p{Ps}\p{Pe}\p{Pi}\p{Pf}"']/u;

function hasClaimBoundary(
  text: string,
  index: number,
  direction: -1 | 1,
): boolean {
  let cursor = index;
  while (/[`*_~]/u.test(text.charAt(cursor))) {
    cursor += direction;
  }
  if (direction === -1 && text.charAt(cursor) === ">") {
    return /^[> ]+$/u.test(text.slice(0, cursor + 1));
  }
  const outside = cursor < 0 || cursor >= text.length;
  return outside || CLAIM_BOUNDARY.test(text.charAt(cursor));
}

function repeatsClaim(text: string, claims: readonly string[]): boolean {
  const normalized = normalizeClaim(text);
  return claims.some((claim) => {
    let index = normalized.indexOf(claim);
    while (index !== -1) {
      const start = hasClaimBoundary(normalized, index - 1, -1);
      const complete = hasClaimBoundary(normalized, index + claim.length, 1);
      if (start && complete) {
        return true;
      }
      index = normalized.indexOf(claim, index + 1);
    }
    return false;
  });
}

export function omitRejectedClaims<T extends { summary: string }>(
  items: T[],
  rejected: readonly string[],
  fallback: string,
): T[] {
  if (!rejected.length) {
    return items;
  }
  const claims = collectRejectedClaims(rejected);
  return items.map((item) => {
    const repeats = repeatsClaim(item.summary, claims);
    return repeats ? { ...item, summary: fallback } : item;
  });
}
