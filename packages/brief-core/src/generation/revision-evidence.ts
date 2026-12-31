import { z } from "zod/v4";
import {
  RevisionEffectsSchema,
  MAX_REVISION_EFFECTS,
  MAX_EFFECT_SUPPORT,
  type RevisionEffect,
  type LineRange,
} from "../types";
import type { FileDiff } from "../diff/file-diff";
import { parsePatchPaths } from "../diff/chunk-layout/logic/header-paths";
import { parsePatchRows } from "../diff/patch-rows";

const MAX_QUOTE_LENGTH = 180;
const EffectFields = RevisionEffectsSchema.element.shape;
const ProposedSupportSchema = EffectFields.support.element.extend({
  quote: z.string().trim().min(1).max(MAX_QUOTE_LENGTH),
});
export const ProposedEffectSchema = z.strictObject({
  text: EffectFields.text,
  support: z.array(ProposedSupportSchema).min(1).max(MAX_EFFECT_SUPPORT),
  rows: EffectFields.rows,
});

type Proposal = z.infer<typeof ProposedEffectSchema>;
type Reference = z.infer<typeof ProposedSupportSchema>;
interface EvidenceChunk {
  id: string;
  file: string;
  addedRanges: readonly LineRange[];
  removedRanges: readonly LineRange[];
}

interface RevisionEvidence {
  files: readonly FileDiff[];
  original: readonly EvidenceChunk[];
  surviving: readonly EvidenceChunk[];
  lead: string;
  proposals: readonly unknown[];
}

interface FittedRevision {
  lead: string;
  effects?: RevisionEffect[];
}

function findOwner(
  chunks: readonly EvidenceChunk[],
  ref: Reference,
): EvidenceChunk | undefined {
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

function verifyReference(input: RevisionEvidence, ref: Reference): boolean {
  const original = findOwner(input.original, ref);
  const fitted = findOwner(input.surviving, ref);
  if (!original || !fitted || original.file !== fitted.file) {
    return false;
  }
  const files = input.files.filter((file) => file.file === original.file);
  const [file] = files;
  if (
    !file ||
    files.length !== 1 ||
    parsePatchPaths(file.patch)?.post !== file.file
  ) {
    return false;
  }
  const rows = parsePatchRows(file.patch).filter((row) =>
    ref.side === "old"
      ? row.oldLine === ref.line && row.newLine === undefined
      : row.newLine === ref.line && row.oldLine === undefined,
  );
  return rows.length === 1 && rows[0]?.content.trim() === ref.quote;
}

function containsValue(source: string, value: string): boolean {
  const start = source.indexOf(value);
  if (start < 0 || start !== source.lastIndexOf(value)) {
    return false;
  }
  const adjacent =
    (source[start - 1] ?? "") + (source[start + value.length] ?? "");
  return !/[\p{L}\p{N}_.]/u.test(adjacent);
}

function supportedRows(proposal: Proposal): RevisionEffect["rows"] {
  return proposal.rows?.filter((row) => {
    const before = proposal.support.some(
      (ref) => ref.side === "old" && containsValue(ref.quote, row.before),
    );
    const after = proposal.support.some(
      (ref) => ref.side === "new" && containsValue(ref.quote, row.after),
    );
    return before && after && row.before !== row.after;
  });
}

function fitEffect(
  input: RevisionEvidence,
  raw: unknown,
  first: boolean,
): RevisionEffect | undefined {
  const parsed = ProposedEffectSchema.safeParse(raw);
  if (!parsed.success) {
    return undefined;
  }
  const proposal = parsed.data;
  if (
    first !== (proposal.text === undefined) ||
    !proposal.support.every((ref) => verifyReference(input, ref))
  ) {
    return undefined;
  }
  const effect: RevisionEffect = {
    support: proposal.support.map(({ chunkId, side, line }) => ({
      chunkId,
      side,
      line,
    })),
  };
  const rows = supportedRows(proposal);
  if (rows?.length) {
    effect.rows = rows;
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
  let lead = input.lead;
  for (const [index, raw] of input.proposals
    .slice(0, MAX_REVISION_EFFECTS)
    .entries()) {
    const effect = fitEffect(input, raw, index === 0);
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
    const count = new Set(input.files.map((file) => file.file)).size;
    return {
      lead:
        count === 1
          ? "This revision changes one file."
          : `This revision changes ${count} files.`,
    };
  }
  return { lead, effects };
}
