import type { Logger } from "generators";
import type { Effort } from "types/generator-config";
import type { Mutable } from "types/utils";
import { planAnchoredGeneration, stitchBrief } from "../../anchoring";
import type { AnchorPlan, AnchorPlanArgs } from "../../anchoring/types";
import type { FetchedPr, PrMetadata } from "../../github/types";
import type { MediaItem } from "../../media";
import { toPrStack } from "../../pr-stack";
import type { AnchorWarning, Brief } from "../../types";
import {
  carryDraftBrief,
  DEFAULT_EFFORT,
  generateDraftBrief,
  type DraftBrief,
  type DraftBriefOptions,
} from "../categorize";
import { validateFinalBrief } from "../final-validation";
import { readInputFingerprint } from "../input-fingerprint";
import {
  generateMultiCallBrief,
  hasStoredGrouping,
  isOutputCut,
} from "../multi-call";
import type { MultiCallAnchor } from "../multi-call/types";
import { decideCallPlan } from "../size";
import { writeProductDiff } from "../product-diff";
import { buildUnavailableProductDiff } from "../product-diff/utils";
import { pickSummaryMedia, readDescriptionMedia } from "../summary-media";
import { CallPlanKinds, type CallPlan, type CallPlanKind } from "../size/types";
import { createWarningCollector, formatGenerationWarnings } from "../warnings";
import {
  GenerationWarningKinds,
  type GenerationWarning,
  type WarningCollector,
} from "../warnings/types";
import type { LockfileSummary } from "../shortened/types";
import type {
  BriefAnchoring,
  GenerateBriefOptions,
  GenerateBriefOutput,
  PreviousBriefInput,
} from "./types";

const STITCH_CHECK = "anchored stitch";
const NO_HOOKS_NOTE =
  "call plan: running as one call, since the caller passed no multi-call hooks";

function discardLog(): void {}

function buildPlanArgs(previous: PreviousBriefInput): AnchorPlanArgs {
  const args: Mutable<AnchorPlanArgs> = {
    previousBrief: previous.brief,
    span: previous.span,
  };

  if (previous.chainGroupIds !== undefined) {
    args.chainGroupIds = previous.chainGroupIds;
  }

  return args;
}

function describeCallPlan(plan: CallPlan): string {
  return `call plan: ${plan.kind} (estimated diff ${plan.estimatedDiffTokens} tokens, ${plan.hunkCount} hunks)`;
}

function stampWarnings(
  brief: Brief,
  warnings: readonly GenerationWarning[],
): Brief {
  if (warnings.length === 0) {
    return brief;
  }
  return { ...brief, generationWarnings: formatGenerationWarnings(warnings) };
}

interface BriefRun {
  readonly options: GenerateBriefOptions;
  readonly effort: Effort;
  readonly lockfileSummaries: ReadonlyMap<string, LockfileSummary>;
  readonly log: Logger;
  readonly warnings: WarningCollector;
  /** The description's Media, read once: the brief prompts note them, the Summary Media call picks from them. */
  readonly media: readonly MediaItem[];
}

/** The finished brief with its Summary Media, picked in a call of its own when the description holds Media. */
async function addSummaryMedia(brief: Brief, run: BriefRun): Promise<Brief> {
  if (run.media.length === 0) {
    return brief;
  }
  const summaryMedia = await pickSummaryMedia({
    generator: run.options.generator,
    pr: run.options.pr,
    media: run.media,
    summary: brief.summary,
    effort: run.effort,
    log: run.log,
    warnings: run.warnings,
  });
  if (summaryMedia === undefined) {
    return brief;
  }
  return { ...brief, summaryMedia };
}

/**
 * The finished brief with its Product diff: written in a call of its own
 * after a brief that ran as one call, which read the whole diff, and marked
 * unavailable after a multi-call run, where no call did. A failed call
 * leaves the brief without the section.
 */
async function addProductDiff(
  brief: Brief,
  run: BriefRun,
  ranAs: CallPlanKind,
): Promise<Brief> {
  if (ranAs === CallPlanKinds.MULTI) {
    return { ...brief, productDiff: buildUnavailableProductDiff() };
  }

  const productDiff = await writeProductDiff({
    generator: run.options.generator,
    pr: run.options.pr,
    changeGroups: brief.changeGroups,
    previous: run.options.previous?.brief.productDiff,
    effort: run.effort,
    log: run.log,
    warnings: run.warnings,
  });
  if (productDiff === undefined) {
    return brief;
  }
  return { ...brief, productDiff };
}

/** The sections written after the brief, each in a call of its own. */
async function addLateSections(
  brief: Brief,
  run: BriefRun,
  ranAs: CallPlanKind,
): Promise<Brief> {
  const withMedia = await addSummaryMedia(brief, run);
  return addProductDiff(withMedia, run, ranAs);
}

function buildBriefOutput(
  brief: Brief,
  warnings: WarningCollector,
  ranAs: CallPlanKind,
  anchoring?: BriefAnchoring,
): GenerateBriefOutput {
  const listed = warnings.listWarnings();
  const output: Mutable<GenerateBriefOutput> = {
    brief: stampWarnings(brief, listed),
    warnings: listed,
    ranAs,
  };
  if (anchoring !== undefined) {
    output.anchoring = anchoring;
  }
  return output;
}

/**
 * A multi-call run. Over a previous brief it plans the carry first and hands
 * the plan to `onPlan`; the grouping and detail calls then cover the files
 * outside the frozen groups, and the stitch carries those groups and
 * descends the re-looked ones, as an anchored single call does.
 */
async function runMultiCall(run: BriefRun): Promise<GenerateBriefOutput> {
  const { options, effort, lockfileSummaries, log, warnings } = run;
  const { previous } = options;
  const plan =
    previous === undefined
      ? undefined
      : planAnchoredGeneration(buildPlanArgs(previous));
  if (previous !== undefined && plan !== undefined) {
    await previous.onPlan?.(plan);
  }
  const draft = await generateMultiCallBrief({
    pr: options.pr,
    headIndex: options.headIndex,
    commitRange: options.commitRange,
    generator: options.generator,
    groupingEffort: options.groupingEffort ?? effort,
    detailEffort: options.detailEffort ?? effort,
    repoContext: options.repoContext,
    lockfileSummaries,
    gitAttributes: options.gitAttributes,
    forcedOutlineForm: options.forcedOutlineForm,
    detailConcurrency: options.detailConcurrency,
    anchor: readMultiCallAnchor(previous, plan),
    hooks: options.multiCallHooks,
    holdsMedia: run.media.length > 0,
    log,
    warnings,
  });
  if (plan !== undefined) {
    const stitched = stitchAnchoredBrief(run, plan, draft);
    const brief = await addLateSections(
      stitched.brief,
      run,
      CallPlanKinds.MULTI,
    );
    return buildBriefOutput(
      brief,
      warnings,
      CallPlanKinds.MULTI,
      stitched.anchoring,
    );
  }
  const validated = validateFinalBrief({
    ...draft,
    carriedChunkIds: [],
    acceptsRevisionDroppedChecks: false,
    warnings,
    lockfileSummaries,
  });
  const brief = await addLateSections(validated, run, CallPlanKinds.MULTI);
  return buildBriefOutput(brief, warnings, CallPlanKinds.MULTI);
}

function buildDraftOptions(run: BriefRun): DraftBriefOptions {
  const { options, effort, log, warnings } = run;
  return {
    pr: options.pr,
    headIndex: options.headIndex,
    commitRange: options.commitRange,
    generator: options.generator,
    log,
    repoContext: options.repoContext,
    effort,
    anchor: undefined,
    holdsMedia: run.media.length > 0,
    warnings,
  };
}

function readMultiCallAnchor(
  previous: PreviousBriefInput | undefined,
  plan: AnchorPlan | undefined,
): MultiCallAnchor | undefined {
  if (previous === undefined || plan === undefined) {
    return undefined;
  }
  return { previousBrief: previous.brief, plan };
}

/** An anchored run's brief: the draft and the plan stitched and validated once. */
interface AnchoredBrief {
  readonly brief: Brief;
  readonly anchoring: BriefAnchoring;
}

/** The plan's warnings stored on the Brief; a Brief that lost nothing holds none. */
function stampAnchorWarnings(
  brief: Brief,
  anchorWarnings: readonly AnchorWarning[],
): Brief {
  if (anchorWarnings.length === 0) {
    return brief;
  }
  return { ...brief, anchorWarnings: [...anchorWarnings] };
}

/** The draft and the plan stitched and validated once, as one anchored run. */
function stitchAnchoredBrief(
  run: BriefRun,
  plan: AnchorPlan,
  draft: DraftBrief,
): AnchoredBrief {
  const { options, lockfileSummaries, warnings } = run;
  const {
    brief: stitched,
    issues,
    ...anchoring
  } = stitchBrief({
    generated: draft.brief,
    plan,
    prFiles: options.pr.meta.files.map((file) => file.path),
  });
  warnings.reportIssues(STITCH_CHECK, issues);
  const validated = validateFinalBrief({
    brief: stitched,
    context: draft.context,
    carriedChunkIds: anchoring.carriedChunkIds,
    acceptsRevisionDroppedChecks: true,
    warnings,
    lockfileSummaries,
  });
  const brief = stampAnchorWarnings(validated, plan.warnings);
  return { brief, anchoring: { plan, ...anchoring } };
}

/** The pull request as fetched, under the stack the previous brief was written over. */
function restorePreviousStack(pr: FetchedPr, previous: Brief): FetchedPr {
  const { stack: _current, ...metaOutsideStack } = pr.meta;
  const meta: PrMetadata = metaOutsideStack;
  if (previous.pr.stack !== undefined) {
    meta.stack = toPrStack(previous.pr.stack);
  }
  return { ...pr, meta };
}

/**
 * A push whose span changed no file, left every group carrying and moved
 * nothing the previous brief read beside the diff but the stack around the
 * PR: that brief carried whole over the new head, with no model call. It
 * keeps the stack and the fingerprint it was written over, so the page can
 * tell that stack from the live one. The hop goes to `onPlan` first, so a
 * Brief row never lands without it.
 */
async function carryUnchangedSpan(
  run: BriefRun,
): Promise<GenerateBriefOutput | undefined> {
  const { previous, repoContext } = run.options;
  if (previous?.span?.changedFiles.length !== 0) {
    return undefined;
  }
  const plan = planAnchoredGeneration(buildPlanArgs(previous));
  if (plan.reLook.length > 0) {
    return undefined;
  }

  const pr = restorePreviousStack(run.options.pr, previous.brief);
  const inputFingerprint = readInputFingerprint(pr, repoContext);
  if (previous.brief.inputFingerprint !== inputFingerprint) {
    return undefined;
  }
  const draft = carryDraftBrief(
    { ...buildDraftOptions(run), pr },
    previous.brief,
  );

  await previous.onPlan?.(plan);
  const stitched = stitchAnchoredBrief(run, plan, draft);
  return buildBriefOutput(
    { ...stitched.brief, inputFingerprint },
    run.warnings,
    CallPlanKinds.SINGLE,
    stitched.anchoring,
  );
}

/** Fresh without `previous`, else plan the carry, generate against the anchor view and stitch. */
async function runSingleCall(run: BriefRun): Promise<GenerateBriefOutput> {
  const { options, lockfileSummaries, warnings } = run;
  const { previous } = options;
  const draftOptions = buildDraftOptions(run);

  if (previous === undefined) {
    const draft = await generateDraftBrief(draftOptions);
    const validated = validateFinalBrief({
      ...draft,
      carriedChunkIds: [],
      acceptsRevisionDroppedChecks: false,
      warnings,
      lockfileSummaries,
    });
    const brief = await addLateSections(validated, run, CallPlanKinds.SINGLE);
    return buildBriefOutput(brief, warnings, CallPlanKinds.SINGLE);
  }

  const plan = planAnchoredGeneration(buildPlanArgs(previous));
  await previous.onPlan?.(plan);
  const draft = await generateDraftBrief({
    ...draftOptions,
    anchor: {
      previousBrief: previous.brief,
      frozenGroupIds: plan.frozen.map((carry) => carry.group.id),
    },
  });
  const stitched = stitchAnchoredBrief(run, plan, draft);
  const brief = await addLateSections(
    stitched.brief,
    run,
    CallPlanKinds.SINGLE,
  );
  return buildBriefOutput(
    brief,
    warnings,
    CallPlanKinds.SINGLE,
    stitched.anchoring,
  );
}

/** The single or multi-call run the call plan and hooks pick. */
async function routeBrief(
  run: BriefRun,
  callPlan: CallPlan,
): Promise<GenerateBriefOutput> {
  const { options, log, warnings } = run;
  const hooks = options.multiCallHooks;
  const plansMultiCall = callPlan.kind === CallPlanKinds.MULTI;
  if (hooks === undefined) {
    if (plansMultiCall) {
      log(NO_HOOKS_NOTE);
    }
    return runSingleCall(run);
  }
  if (plansMultiCall) {
    return runMultiCall(run);
  }

  if (await hasStoredGrouping(hooks, log)) {
    warnings.report({
      kind: GenerationWarningKinds.SINGLE_CALL_CUT,
      message:
        "an earlier attempt's single call reached the output cap; this attempt resumed its multi-call run from the stored parts",
    });
    return runMultiCall(run);
  }
  try {
    return await runSingleCall(run);
  } catch (error) {
    if (!isOutputCut(error)) {
      throw error;
    }
    const retryWarnings = createWarningCollector(log);
    retryWarnings.report({
      kind: GenerationWarningKinds.SINGLE_CALL_CUT,
      message:
        "the single call's answer reached the output cap; the brief was generated as a multi-call run instead",
    });
    return runMultiCall({ ...run, warnings: retryWarnings });
  }
}

/**
 * Generate one Brief: a multi-call run when the call plan says so and the
 * caller passed `multiCallHooks`, else one call; with hooks, a single call
 * whose answer is cut at the output cap re-runs once as a multi-call run,
 * which starts its own warning list so the cut call's warnings are not
 * counted twice, and a retry whose span holds that run's grouping part
 * resumes it without sending the single call again. Validation runs once, over the final chunk set; nothing
 * after the model call fails the generation. Every brief it returns
 * carries the fingerprint of the inputs it read beside the diff.
 */
export async function generateBrief(
  options: GenerateBriefOptions,
): Promise<GenerateBriefOutput> {
  const log = options.log ?? discardLog;
  const callPlan = decideCallPlan({
    diff: options.pr.diff,
    forceMultiCall: options.forceMultiCall,
  });
  log(describeCallPlan(callPlan));
  const run: BriefRun = {
    options,
    effort: options.effort ?? DEFAULT_EFFORT,
    lockfileSummaries: options.lockfileSummaries ?? new Map(),
    log,
    warnings: createWarningCollector(log),
    media: readDescriptionMedia(options.pr),
  };

  const carried = await carryUnchangedSpan(run);
  if (carried !== undefined) {
    return carried;
  }
  const output = await routeBrief(run, callPlan);
  const inputFingerprint = readInputFingerprint(
    options.pr,
    options.repoContext,
  );
  return { ...output, brief: { ...output.brief, inputFingerprint } };
}
