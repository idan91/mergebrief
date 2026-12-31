import { sanitizeUntrustedDiff } from "./untrusted-text";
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
  proposals: readonly unknown[];
}

interface FittedRevision {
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
  input: RevisionEvidence,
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
  patches: readonly FileDiff[],
  path: string,
  ref: RevisionReference,
) {
  const files = patches.filter((file) => file.file === path);
  const [file] = files;
  if (!file || files.length !== 1) {
    return undefined;
  }
  const paths = parsePatchPaths(file.patch);
  if (paths?.post !== path) {
    return undefined;
  }

  const patch = sanitizeUntrustedDiff(file.patch);
  const rows = parsePatchRows(patch);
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
  if (patch !== file.patch) {
    const source = file.patch.split("\n")[match.patchLine];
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

function isSingleReplacement(
  input: RevisionEvidence,
  before: RevisionReference,
  after: RevisionReference,
): boolean {
  const owner = findOwner(input.original, before);
  const file = input.files.find((item) => item.file === owner?.file);
  if (!file) {
    return false;
  }
  const rows = parsePatchRows(file.patch);
  const index = rows.findIndex(
    (row) => isRemovedRow(row) && row.oldLine === before.line,
  );
  const removed = rows[index];
  const added = rows[index + 1];
  if (
    !removed ||
    !added ||
    !isAddedRow(added) ||
    removed.content.trim() !== before.quote ||
    added.content.trim() !== after.quote ||
    added.newLine !== after.line ||
    added.hunk !== removed.hunk
  ) {
    return false;
  }
  const isolated = [rows[index - 1], rows[index + 2]].every(
    (row) =>
      !row ||
      row.hunk !== removed.hunk ||
      (!isAddedRow(row) && !isRemovedRow(row)),
  );
  return isolated;
}

// A missing prefix can hide a block comment, template or continued string.
function hasAssignmentContext(file: FileDiff, ref: RevisionReference): boolean {
  const paths = parsePatchPaths(file.patch);
  const path = ref.side === "old" ? paths?.pre : paths?.post;
  const source =
    path && /\.[cm]?[jt]s$/.test(path) && !/\.d\.[cm]?ts$/.test(path);
  if (!source) {
    return false;
  }
  let expected = 1;
  for (const row of parsePatchRows(file.patch)) {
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
  input: RevisionEvidence,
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
    const paired =
      context === readValueContext(after.quote, row.after, row.condition) &&
      isSingleReplacement(input, before, after);
    const owner = findOwner(input.original, before);
    const key = JSON.stringify([owner?.file, before.line, after.line]);
    if (!paired || pairedLines.has(key)) {
      return undefined;
    }
    pairedLines.add(key);
    const sources = input.endpoints
      ? [input.files, input.endpoints]
      : [input.files];
    const complete = sources.every((files) => {
      const file = files.find((item) => item.file === owner?.file);
      const matched =
        file &&
        hasAssignmentContext(file, before) &&
        hasAssignmentContext(file, after);
      return matched;
    });
    if (complete) {
      rows.push(row);
    }
  }
  return rows;
}

function matchesCaller(
  input: RevisionEvidence,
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
  input: RevisionEvidence,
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
  if (input.proposals.length === 0) {
    return { lead: input.lead };
  }
  const effects: RevisionEffect[] = [];
  const pairedLines = new Set<string>();
  let lead = input.lead;
  for (const [index, raw] of input.proposals
    .slice(0, MAX_REVISION_EFFECTS)
    .entries()) {
    const effect = fitEffect(input, raw, index === 0, pairedLines);
    if (!effect) {
      continue;
    }
    if (effects.length === 0 && effect.text !== undefined) {
      lead = effect.text;
      delete effect.text;
    }
    effects.push(effect);
  }
  if (!effects.length) {
    return { lead: "" };
  }
  return { lead, effects };
}
