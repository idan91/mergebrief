import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod/v4";
import { AnchorStates, type Effort, type Result } from "types";
import {
  generateBrief,
  planAnchoredGeneration,
  readInputFingerprint,
  splitDiffByFile,
  type AnchorPlan,
  type GenerateBriefOptions,
} from "brief-core";
import { extractMedia } from "brief-core/media";
import {
  BetweenHeadsKinds,
  buildFastForwardSpan,
  buildPrSpan,
  isSpanUnchanged,
  type PrSpan,
} from "brief-core/pr-span";
import {
  BriefSchema,
  ReviewCommentSchema,
  type Brief,
  type ReviewComment,
} from "brief-core/types";
import type { Generator } from "generators";
import { textLengthNotes } from "./length";
import {
  BaselineModes,
  loadBaseline,
  saveBaseline,
  type BaselineMode,
  type CaseBaseline,
} from "./baseline";
import {
  FixtureSchema,
  readCaseJson,
  toRepoContext,
  toFetchedPr,
  type EvalFixture,
} from "./loadCase";
import { findDuplicateId } from "./properties";
import type { CaseOutcome } from "./report";
import {
  BASE_BRIEF_INDEX,
  generateDeltaRun,
  generateNarrativeRun,
  readSpanSkip,
  REVISED_BRIEF_INDEX,
  type DeltaEvalProperty,
  type DeltaRun,
  type NarrativeEvalProperty,
  type NarrativeRun,
  type RevisionSpanInputs,
} from "./revision-runs";
import { persistRunBriefs } from "./specimens";

/**
 * Pair properties run the production `generateBrief` entry, fresh then anchored.
 * Unbaselined cases withhold verdicts. Establish baselines only through explicit review
 * after proving that deliberately broken pairs fail their predicates.
 */

const LineNumberSchema = z.number().int().nonnegative();

const HopSchema = z.array(
  z.object({
    file: z.string(),
    hunks: z.array(
      z.object({
        oldStart: LineNumberSchema,
        oldLines: LineNumberSchema,
        newStart: LineNumberSchema,
        newLines: LineNumberSchema,
      }),
    ),
  }),
);

/** The production read's span without its two diffs, which `filteredSpan` and `unfilteredSpan` hold. */
const RecordedSpanSchema = z.object({
  changedFiles: z.array(z.string()),
  unchangedFiles: z.array(z.string()),
  unpairableFiles: z.array(z.string()),
  hop: HopSchema,
  oldSideHop: HopSchema,
  isUnchanged: z.boolean(),
});

export type RecordedSpan = z.infer<typeof RecordedSpanSchema>;

const PairIncrementSchema = z.object({
  /** The PR's own change between the heads, hunks touching no PR line dropped; "" when the push left the PR diff unchanged. */
  filteredSpan: z.string(),
  /** Every between-heads hunk of the changed files; on a fast-forward, the three-dot diff. */
  unfilteredSpan: z.string(),
  /** The span the worker's read built, as `capture-pair` records it; the harness reads it instead of rebuilding one. */
  span: RecordedSpanSchema.optional(),
});

const CheckpointSchema = z.object({
  unpairableFiles: RecordedSpanSchema.shape.unpairableFiles.optional(),
  baselineSha: z.string().min(1),
  prevBaseSha: z.string().min(1),
  newBaseSha: z.string().min(1),
  headSha: z.string().min(1),
  baselineIndex: z.number().int().positive().nullable(),
  filteredSpan: z.string(),
  unfilteredSpan: z.string(),
});

const PairFixtureSchema = z
  .object({
    checkpoint: CheckpointSchema.optional(),
    base: FixtureSchema,
    revised: FixtureSchema,
    increment: PairIncrementSchema,
    /** The base head's Brief, read instead of generating one; it carries the input fingerprint of the base inputs it was written from. */
    baseBrief: BriefSchema.required({ inputFingerprint: true }).optional(),
    /** Review comments that existed at the revised head; the delta reads them only on the case's opt-in. */
    reviewComments: z.array(ReviewCommentSchema).optional(),
  })
  .refine(
    ({ checkpoint, revised, base, increment }) => {
      if (!checkpoint) {
        return true;
      }
      const target = revised.commitRange;
      const invalidTarget =
        checkpoint.headSha !== target.head ||
        checkpoint.newBaseSha !== target.base ||
        checkpoint.baselineSha === target.head;
      if (invalidTarget) {
        return false;
      }
      if (checkpoint.baselineSha === base.commitRange.head) {
        const shared =
          checkpoint.prevBaseSha === base.commitRange.base &&
          checkpoint.baselineIndex === BASE_BRIEF_INDEX &&
          checkpoint.filteredSpan === increment.filteredSpan &&
          checkpoint.unfilteredSpan === increment.unfilteredSpan;
        return shared;
      }
      const distinct =
        checkpoint.baselineIndex === null &&
        checkpoint.prevBaseSha === target.base;
      return distinct;
    },
    { message: "checkpoint refs must match the revised head and base" },
  );

/** A pair.json as written to disk, before parsing. */
export type PairFixtureFile = z.input<typeof PairFixtureSchema>;

export const PAIR_FILE = "pair.json";

export interface PairFixture {
  base: EvalFixture;
  revised: EvalFixture;
  filteredSpan: string;
  unfilteredSpan: string;
  checkpoint?: z.infer<typeof CheckpointSchema>;
  recordedSpan?: RecordedSpan;
  baseBrief?: Brief;
  reviewComments?: ReviewComment[];
}

/** One scored revision pair: both persisted-shape briefs plus the plan. */
export interface RevisionPair {
  base: Brief;
  revised: Brief;
  plan: AnchorPlan;
}

/**
 * One mechanical predicate over a revision pair. Same register as
 * `EvalProperty`: anchor on run-stable facts, group survival, id carry,
 * attribute presence, coverage, never chunk boundaries or free-form text.
 */
export interface PairEvalProperty {
  id: string;
  description: string;
  check(pair: RevisionPair): boolean;
}

export interface PairCase {
  id: string;
  dir: string;
  fixture: PairFixture;
  properties: PairEvalProperty[];
  /** Empty when the case does not opt into the narrative. */
  narrativeProperties: NarrativeEvalProperty[];
  /** Empty when the case does not opt into the delta. */
  deltaProperties: DeltaEvalProperty[];
  /** The delta reads `reviewComments`, as the dev CLI does; the worker sends none, so off by default. */
  deltaReadsReviewComments: boolean;
  /** Every Brief the case generates runs through the multi-call engine, as the `forceMultiCall` generator config does; a stored `baseBrief` is read as stored. */
  forceMultiCall: boolean;
  /** Where the case's pair.json lives: its own dir, or a twin's base case's. */
  fixtureDir: string;
  /** The case never runs without a stored `baseBrief`: generating one per run costs too much. */
  requiresBaseBrief: boolean;
}

/** The shape every property list shares; the check's argument differs per list. */
interface ScoredProperty<Run> {
  id: string;
  description: string;
  check(run: Run): boolean;
}

/** The run argument cannot be checked at runtime; a case's expected.ts owns that. */
function isProperty<Run>(value: unknown): value is ScoredProperty<Run> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "id") === "string" &&
    typeof Reflect.get(value, "description") === "string" &&
    typeof Reflect.get(value, "check") === "function"
  );
}

/**
 * Load every `pair-cases/<id>/` (pair.json + expected.ts exporting
 * `pairProperties`). A missing directory is an empty source, not an error,
 * the pair source lands incrementally.
 */
export async function loadPairCases(
  pairsDir: string,
  onlyCase?: string,
): Promise<Result<PairCase[], string>> {
  if (!existsSync(pairsDir)) {
    return { ok: true, value: [] };
  }
  const ids = readdirSync(pairsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted((a, b) => a.localeCompare(b));
  const selected =
    onlyCase === undefined ? ids : ids.filter((id) => id === onlyCase);
  if (onlyCase !== undefined && selected.length === 0) {
    return {
      ok: false,
      error: `unknown pair case "${onlyCase}" — available: ${ids.join(", ") || "(none)"}`,
    };
  }
  const cases: PairCase[] = [];
  for (const id of selected) {
    // oxlint-disable-next-line no-await-in-loop -- sequential: first bad case aborts the load
    const loaded = await loadOnePair(id, join(pairsDir, id));
    if (!loaded.ok) {
      return loaded;
    }
    cases.push(loaded.value);
  }
  return { ok: true, value: cases };
}

async function loadOnePair(
  id: string,
  dir: string,
): Promise<Result<PairCase, string>> {
  const caseLabel = `pair case "${id}"`;
  const expectedPath = join(dir, "expected.ts");
  if (!existsSync(expectedPath)) {
    return { ok: false, error: `${caseLabel}: missing expected.ts` };
  }
  const module: unknown = await import(pathToFileURL(expectedPath).href);
  const twin = readTwinOptions(caseLabel, module, dir);
  if (!twin.ok) {
    return twin;
  }
  const raw = readCaseJson(caseLabel, twin.value.fixtureDir, PAIR_FILE);
  if (!raw.ok) {
    return raw;
  }
  const parsed = PairFixtureSchema.safeParse(raw.value);
  if (!parsed.success) {
    return {
      ok: false,
      error: `${caseLabel}: invalid pair.json — ${z.prettifyError(parsed.error)}`,
    };
  }
  const properties = readCaseProperties(caseLabel, module);
  if (!properties.ok) {
    return properties;
  }

  const fixture = shapePairFixture(parsed.data);
  const fixtureCheck = checkFixtureFits(caseLabel, fixture);
  if (!fixtureCheck.ok) {
    return fixtureCheck;
  }
  const commentOptIn = readCommentOptIn(
    caseLabel,
    module,
    fixture,
    properties.value,
  );
  if (!commentOptIn.ok) {
    return commentOptIn;
  }
  const spanSkip = readOptInSpanSkip(
    fixture,
    properties.value,
    commentOptIn.value,
  );
  if (spanSkip !== undefined) {
    return { ok: false, error: `${caseLabel}: ${spanSkip}` };
  }
  const requiresBaseBrief = readExport(module, "requiresBaseBrief") ?? false;
  if (typeof requiresBaseBrief !== "boolean") {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts \`requiresBaseBrief\` must be a boolean`,
    };
  }

  return {
    ok: true,
    value: {
      id,
      dir,
      fixture,
      ...properties.value,
      deltaReadsReviewComments: commentOptIn.value,
      forceMultiCall: twin.value.forceMultiCall,
      fixtureDir: twin.value.fixtureDir,
      requiresBaseBrief,
    },
  };
}

interface TwinOptions {
  /** Where the case's pair.json lives: its own dir, or its base case's. */
  readonly fixtureDir: string;
  readonly forceMultiCall: boolean;
}

function readExport(module: unknown, name: string): unknown {
  return typeof module === "object" && module !== null
    ? Reflect.get(module, name)
    : undefined;
}

/**
 * A twin case runs another case's pair under another engine: `fixtureFrom`
 * names a sibling case whose pair.json it reads, and `forceMultiCall` runs
 * both Briefs through the multi-call engine. Each scores under its own id
 * and baseline.
 */
function readTwinOptions(
  caseLabel: string,
  module: unknown,
  dir: string,
): Result<TwinOptions, string> {
  const forceMultiCall = readExport(module, "forceMultiCall") ?? false;
  if (typeof forceMultiCall !== "boolean") {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts \`forceMultiCall\` must be a boolean`,
    };
  }
  const fixtureFrom = readExport(module, "fixtureFrom");
  if (fixtureFrom === undefined) {
    return { ok: true, value: { fixtureDir: dir, forceMultiCall } };
  }
  const fixtureDir =
    typeof fixtureFrom === "string" ? join(dirname(dir), fixtureFrom) : "";
  if (fixtureDir === "" || !existsSync(fixtureDir)) {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts \`fixtureFrom\` names no sibling case: ${JSON.stringify(fixtureFrom)}`,
    };
  }
  return { ok: true, value: { fixtureDir, forceMultiCall } };
}

type CaseProperties = Pick<
  PairCase,
  "properties" | "narrativeProperties" | "deltaProperties"
>;

/**
 * The case's three property lists. `pairProperties` is required; the other
 * two are each an opt-in. Ids are unique across all three, refused at load
 * time before any generation spends money.
 */
function readCaseProperties(
  caseLabel: string,
  module: unknown,
): Result<CaseProperties, string> {
  const lists = {
    properties: readPropertyExport<RevisionPair>(module, "pairProperties"),
    narrativeProperties: readPropertyExport<NarrativeRun>(
      module,
      "narrativeProperties",
    ),
    deltaProperties: readPropertyExport<DeltaRun>(module, "deltaProperties"),
  };
  if (lists.properties === undefined || lists.properties === "invalid") {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts must export \`pairProperties: PairEvalProperty[]\``,
    };
  }
  if (lists.narrativeProperties === "invalid") {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts \`narrativeProperties\` is not a NarrativeEvalProperty[]`,
    };
  }
  if (lists.deltaProperties === "invalid") {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts \`deltaProperties\` is not a DeltaEvalProperty[]`,
    };
  }

  const value: CaseProperties = {
    properties: lists.properties,
    narrativeProperties: lists.narrativeProperties ?? [],
    deltaProperties: lists.deltaProperties ?? [],
  };
  const all = [
    ...value.properties,
    ...value.narrativeProperties,
    ...value.deltaProperties,
  ];
  if (all.length === 0) {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts exports no properties`,
    };
  }
  const duplicate = findDuplicateId(all);
  if (duplicate !== undefined) {
    return {
      ok: false,
      error: `${caseLabel}: duplicate property id "${duplicate}"`,
    };
  }
  return { ok: true, value };
}

/** An absent export is `undefined`; one that is not a property list is "invalid". */
function readPropertyExport<Run>(
  module: unknown,
  name: string,
): ScoredProperty<Run>[] | "invalid" | undefined {
  const exported =
    typeof module === "object" && module !== null
      ? Reflect.get(module, name)
      : undefined;
  if (exported === undefined) {
    return undefined;
  }
  if (!Array.isArray(exported) || !exported.every(isProperty<Run>)) {
    return "invalid";
  }
  return exported;
}

function checkFixtureFits(
  caseLabel: string,
  fixture: PairFixture,
): Result<void, string> {
  const storedHead = fixture.baseBrief?.commitRange.head;
  const baseHead = fixture.base.commitRange.head;
  if (storedHead !== undefined && storedHead !== baseHead) {
    return {
      ok: false,
      error: `${caseLabel}: baseBrief is for head ${storedHead}, the base head is ${baseHead}`,
    };
  }
  return { ok: true, value: undefined };
}

/** `deltaReadsReviewComments`: absent is false; true needs delta properties and recorded comments. */
function readCommentOptIn(
  caseLabel: string,
  module: unknown,
  fixture: PairFixture,
  properties: CaseProperties,
): Result<boolean, string> {
  const exported =
    typeof module === "object" && module !== null
      ? Reflect.get(module, "deltaReadsReviewComments")
      : undefined;
  if (exported === undefined || exported === false) {
    return { ok: true, value: false };
  }
  if (exported !== true) {
    return {
      ok: false,
      error: `${caseLabel}: expected.ts \`deltaReadsReviewComments\` must be a boolean`,
    };
  }

  if (properties.deltaProperties.length === 0) {
    return {
      ok: false,
      error: `${caseLabel}: deltaReadsReviewComments without deltaProperties scores nothing`,
    };
  }
  if (fixture.reviewComments === undefined) {
    return {
      ok: false,
      error: `${caseLabel}: deltaReadsReviewComments but pair.json has no reviewComments`,
    };
  }
  return { ok: true, value: true };
}

/** A case that opts into the narrative or delta may not ask for a call the worker would skip. */
function readOptInSpanSkip(
  fixture: PairFixture,
  properties: CaseProperties,
  readsReviewComments: boolean,
): string | undefined {
  if (!readsRevisionSpan(properties)) {
    return undefined;
  }
  const source = {
    revised: fixture.revised,
    prevHeadSha: fixture.base.commitRange.head,
    prevBaseSha: fixture.base.commitRange.base,
    filteredSpan: fixture.filteredSpan,
    reviewComments: readsReviewComments ? (fixture.reviewComments ?? []) : [],
  };
  if (properties.narrativeProperties.length > 0) {
    const skip = readSpanSkip(source, false);
    if (skip !== undefined) {
      return skip;
    }
  }
  if (properties.deltaProperties.length === 0) {
    return undefined;
  }
  return readSpanSkip(selectCheckpoint(source, fixture), true);
}

function selectCheckpoint<
  Source extends { prevHeadSha: string; filteredSpan: string },
>(source: Source, fixture: PairFixture): Source {
  const { checkpoint } = fixture;
  if (!checkpoint || checkpoint.baselineSha === source.prevHeadSha) {
    return source;
  }
  return {
    ...source,
    prevHeadSha: checkpoint.baselineSha,
    prevBaseSha: checkpoint.prevBaseSha,
    baselineIndex: checkpoint.baselineIndex,
    filteredSpan: checkpoint.filteredSpan,
    unfilteredSpan: checkpoint.unfilteredSpan,
    unpairableFiles: checkpoint.unpairableFiles,
  };
}

function readsRevisionSpan(
  properties: Pick<CaseProperties, "narrativeProperties" | "deltaProperties">,
): boolean {
  return (
    properties.narrativeProperties.length > 0 ||
    properties.deltaProperties.length > 0
  );
}

function shapePairFixture(
  data: z.infer<typeof PairFixtureSchema>,
): PairFixture {
  const { increment } = data;
  const fixture: PairFixture = {
    base: toEvalFixture(data.base),
    revised: toEvalFixture(data.revised),
    filteredSpan: increment.filteredSpan,
    unfilteredSpan: increment.unfilteredSpan,
  };

  if (data.checkpoint !== undefined) {
    fixture.checkpoint = data.checkpoint;
  }
  if (increment.span !== undefined) {
    fixture.recordedSpan = increment.span;
  }
  if (data.baseBrief !== undefined) {
    fixture.baseBrief = data.baseBrief;
  }
  if (data.reviewComments !== undefined) {
    fixture.reviewComments = data.reviewComments;
  }
  return fixture;
}

/** Zod optionals infer `| undefined`; EvalFixture is exact-optional. */
function toEvalFixture(value: z.infer<typeof FixtureSchema>): EvalFixture {
  const repoContext = toRepoContext(value.repoContext);
  const fixture: EvalFixture = {
    pr: toFetchedPr(value.pr),
    commitRange: value.commitRange,
  };

  if (repoContext !== undefined) {
    fixture.repoContext = repoContext;
  }
  if (value.gitAttributes !== undefined) {
    fixture.gitAttributes = value.gitAttributes;
  }

  return fixture;
}

export interface PairRunResult {
  pairs: RevisionPair[];
  /** Index-aligned with `pairs`; empty when the case does not opt in. */
  narratives: NarrativeRun[];
  deltas: DeltaRun[];
  /** 1-based run number that produced `pairs[i]` (failed runs leave gaps). */
  runNumbers: number[];
  generationFailures: number;
  failureMessages: string[];
}

/**
 * `anchored` = the production path (plan → anchored categorize → stitch).
 * `fresh` = the vacuous-pass probe: BOTH generations run fresh, no anchor
 * view, no stitch, the anchoring-dependent properties MUST fail here, or
 * they are vacuous.
 */
export type PairRunMode = "anchored" | "fresh";

/**
 * The span the worker would read for the pair: the recorded one where the
 * capture kept it. Otherwise it is rebuilt, and fixtures carry no merge
 * base, so one PR base under both heads stands for the fast path; any other
 * pair is built from both PR diffs and the unfiltered span's per-file
 * patches. They carry no blobs either: no run slides over equal lines and no
 * base rename is confirmed, so a group can carry or re-look here where the
 * worker's span would decide it the other way.
 */
export function readPairSpan(fixture: PairFixture): PrSpan {
  const { base, revised, filteredSpan, unfilteredSpan, recordedSpan } = fixture;
  if (recordedSpan !== undefined) {
    return {
      ...recordedSpan,
      filteredDiff: filteredSpan,
      unfilteredDiff: unfilteredSpan,
    };
  }
  if (base.commitRange.base === revised.commitRange.base) {
    return buildFastForwardSpan({
      betweenHeadsDiff: unfilteredSpan,
      newPrDiff: revised.pr.diff,
    });
  }

  const files = splitDiffByFile(unfilteredSpan);
  const betweenHeads = new Map(
    files.map(({ file, patch }) => [
      file,
      { kind: BetweenHeadsKinds.PATCH, patch },
    ]),
  );
  return buildPrSpan({
    prevPrDiff: base.pr.diff,
    newPrDiff: revised.pr.diff,
    betweenHeads,
  });
}

/** The anchor plan the revised run takes over `previousBrief`, with no model call. */
export function planPairAnchoring(
  fixture: PairFixture,
  previousBrief: Brief,
): AnchorPlan {
  return planAnchoredGeneration({ previousBrief, span: readPairSpan(fixture) });
}

/** The generator, its effort and the engine a pair case runs every Brief under. */
interface PairEngine {
  readonly generator: Generator;
  readonly effort: Effort;
  readonly forceMultiCall: boolean;
}

function makeFixtureOptions(
  fixture: EvalFixture,
  headIndex: number,
  engine: PairEngine,
): GenerateBriefOptions {
  return {
    pr: fixture.pr,
    headIndex,
    commitRange: fixture.commitRange,
    generator: engine.generator,
    effort: engine.effort,
    forceMultiCall: engine.forceMultiCall,
    repoContext: fixture.repoContext,
    gitAttributes: fixture.gitAttributes,
    multiCallHooks: {},
  };
}

/** The base head's Brief generated as a run would, for a case to store. */
export async function generateBaseBrief(
  pairCase: PairCase,
  generator: Generator,
  effort: Effort,
): Promise<Brief> {
  const engine: PairEngine = {
    generator,
    effort,
    forceMultiCall: pairCase.forceMultiCall,
  };
  const { brief } = await generateBrief(
    makeFixtureOptions(pairCase.fixture.base, BASE_BRIEF_INDEX, engine),
  );
  return brief;
}

async function readBaseBrief(
  fixture: PairFixture,
  engine: PairEngine,
): Promise<Brief> {
  if (fixture.baseBrief !== undefined) {
    return fixture.baseBrief;
  }
  const { brief } = await generateBrief(
    makeFixtureOptions(fixture.base, BASE_BRIEF_INDEX, engine),
  );
  return brief;
}

async function runPair(
  fixture: PairFixture,
  engine: PairEngine,
  mode: PairRunMode,
): Promise<RevisionPair> {
  const base = await readBaseBrief(fixture, engine);
  const revisedOptions = makeFixtureOptions(
    fixture.revised,
    REVISED_BRIEF_INDEX,
    engine,
  );

  if (mode === "fresh") {
    // No stitch and no anchor stamp, the anchored-path guarantees are
    // absent by design. The plan rides along for inspection.
    const plan = planPairAnchoring(fixture, base);
    const { brief: revised } = await generateBrief(revisedOptions);
    return { base, revised, plan };
  }

  const { brief: revised, anchoring } = await generateBrief({
    ...revisedOptions,
    previous: { brief: base, span: readPairSpan(fixture) },
  });
  if (anchoring === undefined) {
    throw new Error("anchored run returned no plan");
  }
  return {
    base,
    revised: { ...revised, anchor: { state: AnchorStates.ANCHORED } },
    plan: anchoring.plan,
  };
}

interface PairRun {
  pair: RevisionPair;
  narrative?: NarrativeRun;
  delta?: DeltaRun;
}

/** One run: the pair, then the narrative and the delta the case opts into. */
async function runPairWithSpan(
  pairCase: PairCase,
  generator: Generator,
  effort: Effort,
  mode: PairRunMode,
): Promise<PairRun> {
  const { fixture } = pairCase;
  const engine: PairEngine = {
    generator,
    effort,
    forceMultiCall: pairCase.forceMultiCall,
  };
  const pair = await runPair(fixture, engine, mode);
  const run: PairRun = { pair };
  if (!readsRevisionSpan(pairCase)) {
    return run;
  }

  const { checkpoint } = fixture;
  const span = readPairSpan(fixture);
  const previous = [
    ...(span.evidenceExclusions ?? span.unpairableFiles),
    ...(span.syntheticFiles ?? []),
  ];
  const shared = checkpoint?.baselineSha === fixture.base.commitRange.head;
  const exclusions = shared ? checkpoint.unpairableFiles : undefined;
  const unpairableFiles = exclusions
    ? [...new Set([...previous, ...exclusions])]
    : previous;
  const inputs: RevisionSpanInputs = {
    revised: fixture.revised,
    prevHeadSha: fixture.base.commitRange.head,
    prevBaseSha: fixture.base.commitRange.base,
    filteredSpan: fixture.filteredSpan,
    unfilteredSpan: fixture.unfilteredSpan,
    deltaReadsReviewComments: pairCase.deltaReadsReviewComments,
    reviewComments: selectDeltaComments(pairCase),
    unpairableFiles,
    generator,
    effort,
  };
  if (pairCase.narrativeProperties.length > 0) {
    run.narrative = await generateNarrativeRun(inputs, pair.revised);
  }
  if (pairCase.deltaProperties.length > 0) {
    run.delta = await generateDeltaRun(selectCheckpoint(inputs, fixture));
  }
  return run;
}

function selectDeltaComments(pairCase: PairCase): readonly ReviewComment[] {
  if (!pairCase.deltaReadsReviewComments) {
    return [];
  }
  return pairCase.fixture.reviewComments ?? [];
}

/**
 * The case as a mode runs it. The delta never reads the revised Brief, so the
 * fresh probe has nothing to show about it and drops its properties.
 */
function scopePairCaseToMode(pairCase: PairCase, mode: PairRunMode): PairCase {
  if (mode === "anchored") {
    return pairCase;
  }
  return { ...pairCase, deltaProperties: [] };
}

/**
 * The baseline without the ids a mode scoped out of the case, so a dropped
 * property reads absent rather than stale.
 */
function scopeBaselineToCase(
  baseline: CaseBaseline | null,
  unscopedCase: PairCase,
  pairCase: PairCase,
): CaseBaseline | null {
  if (baseline === null) {
    return baseline;
  }
  const kept = new Set(pairCase.deltaProperties.map((property) => property.id));
  const dropped = new Set(
    unscopedCase.deltaProperties
      .map((property) => property.id)
      .filter((id) => !kept.has(id)),
  );
  const properties = Object.entries(baseline.properties).filter(
    ([id]) => !dropped.has(id),
  );
  return { ...baseline, properties: Object.fromEntries(properties) };
}

/**
 * The revised Brief's calls: none when an anchored run's span changed no
 * file, the stored base Brief carries every group, and its input
 * fingerprint matches the revised inputs'. A base generated per run has groups no
 * pre-flight can know, and moved inputs may still need the call, so both
 * count it.
 */
function countRevisedBriefCalls(
  fixture: PairFixture,
  mode: PairRunMode,
): number {
  if (mode === "fresh" || fixture.baseBrief === undefined) {
    return 1;
  }
  const span = readPairSpan(fixture);
  if (span.changedFiles.length > 0) {
    return 1;
  }
  const { pr, repoContext } = fixture.revised;
  const inputsMoved =
    fixture.baseBrief.inputFingerprint !==
    readInputFingerprint(pr, repoContext);
  if (inputsMoved) {
    return 1;
  }
  const plan = planAnchoredGeneration({
    previousBrief: fixture.baseBrief,
    span,
  });
  return plan.reLook.length === 0 ? 0 : 1;
}

/** A Brief's calls: its own, plus the Summary Media call one makes after a description holding Media. */
function addSummaryMediaCall(briefCalls: number, side: EvalFixture): number {
  if (briefCalls === 0) {
    return 0;
  }
  const { pr } = side;
  const media = extractMedia(pr.meta.body, {
    repoSlug: `${pr.locator.owner}/${pr.locator.repo}`,
  });
  return media.length > 0 ? briefCalls + 1 : briefCalls;
}

/** Model calls one run of the case makes, multi-call Briefs counted as one. */
export function countPairGenerations(
  pairCase: PairCase,
  mode: PairRunMode = "anchored",
): number {
  const scoped = scopePairCaseToMode(pairCase, mode);
  const { fixture } = scoped;
  const baseCalls = addSummaryMediaCall(
    fixture.baseBrief === undefined ? 1 : 0,
    fixture.base,
  );
  const revisedCalls = addSummaryMediaCall(
    countRevisedBriefCalls(fixture, mode),
    fixture.revised,
  );
  // An unchanged span writes the no-change records with no model call.
  const spanCalls = isSpanUnchanged(scoped.fixture.filteredSpan) ? 0 : 1;
  const narrativeCalls = scoped.narrativeProperties.length > 0 ? spanCalls : 0;
  const deltaSpan = fixture.checkpoint?.filteredSpan ?? fixture.filteredSpan;
  const needsDelta =
    scoped.deltaProperties.length > 0 && !isSpanUnchanged(deltaSpan);
  const deltaCalls = needsDelta ? 1 : 0;
  return baseCalls + revisedCalls + narrativeCalls + deltaCalls;
}

/**
 * Run a pair case N times, serially (same posture as `runCase`). A failure
 * anywhere in a run, either Brief, the stitch, the narrative or the delta,
 * voids that whole run and is recorded.
 */
export async function runPairCase(
  unscopedCase: PairCase,
  generator: Generator,
  effort: Effort,
  runs: number,
  progress: (message: string) => void = () => {},
  mode: PairRunMode = "anchored",
): Promise<PairRunResult> {
  const pairCase = scopePairCaseToMode(unscopedCase, mode);
  const result: PairRunResult = {
    pairs: [],
    narratives: [],
    deltas: [],
    runNumbers: [],
    generationFailures: 0,
    failureMessages: [],
  };
  for (let run = 1; run <= runs; run++) {
    progress(
      `  ${pairCase.id}: run ${run}/${runs} (${countPairGenerations(pairCase, mode)} generations)…`,
    );
    try {
      // oxlint-disable-next-line no-await-in-loop -- serial by design (see runCase)
      const pairRun = await runPairWithSpan(pairCase, generator, effort, mode);
      collectPairRun(result, pairRun, run);
    } catch (error) {
      result.failureMessages.push(
        `run ${run}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  result.generationFailures = result.failureMessages.length;
  return result;
}

function collectPairRun(
  result: PairRunResult,
  pairRun: PairRun,
  runNumber: number,
): void {
  result.pairs.push(pairRun.pair);
  result.runNumbers.push(runNumber);
  if (pairRun.narrative !== undefined) {
    result.narratives.push(pairRun.narrative);
  }
  if (pairRun.delta !== undefined) {
    result.deltas.push(pairRun.delta);
  }
}

export interface PairScoredRuns {
  scores: Map<string, { passes: number; runs: number }>;
  notes: string[];
}

/** Score one property list against every run, mirror of `scoreRuns`. */
export function scorePairRuns<Run>(
  properties: readonly ScoredProperty<Run>[],
  runs: readonly Run[],
  runNumbers: readonly number[],
): PairScoredRuns {
  const duplicate = findDuplicateId(properties);
  if (duplicate !== undefined) {
    throw new Error(`duplicate property id "${duplicate}"`);
  }
  const scores = new Map<string, { passes: number; runs: number }>();
  const notes: string[] = [];
  for (const property of properties) {
    const scored = scorePairProperty(property, runs, runNumbers);
    notes.push(...scored.notes);
    scores.set(property.id, { passes: scored.passes, runs: runs.length });
  }
  return { scores, notes };
}

/** One property over every run: a throwing check is a fail plus a note. */
function scorePairProperty<Run>(
  property: ScoredProperty<Run>,
  runs: readonly Run[],
  runNumbers: readonly number[],
): { passes: number; notes: string[] } {
  let passes = 0;
  const notes: string[] = [];
  for (const [index, run] of runs.entries()) {
    try {
      if (property.check(run)) {
        passes += 1;
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      notes.push(
        `property "${property.id}" threw on run ${runNumbers[index]}: ${reason} (counted as fail)`,
      );
    }
  }

  return { passes, notes };
}

/** The pair, narrative and delta lists scored into one map, in that order. */
function scorePairCase(
  pairCase: PairCase,
  result: PairRunResult,
): PairScoredRuns {
  const { runNumbers } = result;
  const parts = [
    scorePairRuns(pairCase.properties, result.pairs, runNumbers),
    scorePairRuns(pairCase.narrativeProperties, result.narratives, runNumbers),
    scorePairRuns(pairCase.deltaProperties, result.deltas, runNumbers),
  ];
  return {
    scores: new Map(parts.flatMap((part) => [...part.scores])),
    notes: parts.flatMap((part) => part.notes),
  };
}

/** Generic case shape the source selector needs. */
interface SelectableCase {
  id: string;
}

/**
 * Select across BOTH sources: `--case` may name a single OR a pair case; an
 * id in neither is the error; an empty combined source is the error.
 */
export function selectCases<
  Single extends SelectableCase,
  Pair extends SelectableCase,
>(
  singles: readonly Single[],
  pairs: readonly Pair[],
  caseId: string | undefined,
): Result<{ singles: Single[]; pairs: Pair[] }, string> {
  let selectedSingles = [...singles];
  let selectedPairs = [...pairs];
  if (caseId !== undefined) {
    selectedSingles = selectedSingles.filter((c) => c.id === caseId);
    selectedPairs = selectedPairs.filter((c) => c.id === caseId);
    if (selectedSingles.length + selectedPairs.length === 0) {
      const available = [...singles, ...pairs].map((c) => c.id).join(", ");
      return {
        ok: false,
        error: `unknown case "${caseId}" — available: ${available || "(none)"}`,
      };
    }
  }
  if (selectedSingles.length + selectedPairs.length === 0) {
    return { ok: false, error: "no cases found — the case set is empty" };
  }
  return {
    ok: true,
    value: { singles: selectedSingles, pairs: selectedPairs },
  };
}

/**
 * Both Briefs persist, since flaky pair properties need base AND revised
 * specimens; the narrative and the delta persist when the case opts in.
 */
function persistPairSpecimens(
  pairCase: PairCase,
  outDir: string,
  result: PairRunResult,
): void {
  const caseDir = join(outDir, "eval-runs", pairCase.id);
  const { runNumbers, failureMessages } = result;
  const sides = new Map<string, unknown[]>([
    ["base", result.pairs.map((pair) => pair.base)],
    ["revised", result.pairs.map((pair) => pair.revised)],
  ]);
  if (pairCase.narrativeProperties.length > 0) {
    sides.set(
      "narrative",
      result.narratives.map((run) => run.narrative),
    );
  }
  if (pairCase.deltaProperties.length > 0) {
    sides.set(
      "delta",
      result.deltas.map((run) => run.delta),
    );
  }

  for (const [side, briefs] of sides) {
    persistRunBriefs(join(caseDir, side), {
      briefs,
      runNumbers,
      failureMessages,
    });
  }
}

export interface EvaluatedPairCase {
  outcome: CaseOutcome;
  /** Rebaseline mode only: true when this case's baseline was written. */
  rebaselined: boolean;
}

/**
 * Evaluate one pair case end to end: run, persist BOTH sides' specimens,
 * score, load-or-write the baseline. Lives here, not in the CLI, so the
 * whole path is coverable with a fake generator.
 */
export async function evaluatePairCase(
  unscopedCase: PairCase,
  generator: Generator,
  effort: Effort,
  runs: number,
  key: string,
  baselineMode: BaselineMode,
  outDir: string,
  progress: (message: string) => void,
  mode: PairRunMode = "anchored",
): Promise<Result<EvaluatedPairCase, string>> {
  const pairCase = scopePairCaseToMode(unscopedCase, mode);
  const result = await runPairCase(
    pairCase,
    generator,
    effort,
    runs,
    progress,
    mode,
  );
  persistPairSpecimens(pairCase, outDir, result);
  const scored = scorePairCase(pairCase, result);
  const baselinePath = join(pairCase.dir, "baseline.json");
  let baseline: CaseOutcome["baseline"] = null;
  let rebaselined = false;
  if (baselineMode === BaselineModes.COMPARE) {
    const loaded = loadBaseline(baselinePath, key);
    if (!loaded.ok) {
      return loaded;
    }
    baseline = scopeBaselineToCase(loaded.value, unscopedCase, pairCase);
  } else if (baselineMode === BaselineModes.REBASELINE) {
    if (result.generationFailures > 0) {
      progress(
        `  ${pairCase.id}: NOT rebaselining — ${result.generationFailures} run failures`,
      );
      for (const message of result.failureMessages) {
        progress(`    ${message}`);
      }
    } else {
      saveBaseline(baselinePath, {
        key,
        runs: result.pairs.length,
        properties: Object.fromEntries(
          [...scored.scores.entries()].map(([id, score]) => [id, score.passes]),
        ),
      });
      rebaselined = true;
      progress(`  ${pairCase.id}: baseline written (${key})`);
    }
  }
  // NONE: characterization, scores report with no comparison.
  return {
    ok: true,
    value: {
      outcome: {
        caseId: pairCase.id,
        runsRequested: runs,
        runsScored: result.pairs.length,
        generationFailures: result.generationFailures,
        properties: [
          ...pairCase.properties,
          ...pairCase.narrativeProperties,
          ...pairCase.deltaProperties,
        ],
        scores: scored.scores,
        baseline,
        notes: [
          ...result.failureMessages,
          ...scored.notes,
          ...textLengthNotes(
            result.pairs.map((pair) => pair.base),
            "base",
          ),
          ...textLengthNotes(
            result.pairs.map((pair) => pair.revised),
            "revised",
          ),
        ],
      },
      rebaselined,
    },
  };
}
