import {
  buildComparisonMarks,
  categorizeDelta,
  countChangedLines,
  DeltaSkipReasons,
  readDeltaLimit,
  readRatioProbe,
  isHugeSpan,
  shapeDeltaSkipped,
  shapeDeltaUnchanged,
  type DeltaInput,
  type DeltaSpanRef,
} from "brief-core";
import {
  checkDeltaForWrite,
  STORED_BODY_VERSION,
  type StoredDelta,
} from "brief-core/artifact";
import { PrSpanFailureKinds } from "brief-core/pr-span";
import type { DeltaBrief, DeltaSkipReason } from "brief-core/types";
import {
  GenerationKinds,
  type SpanBaseRefs,
  type TenantRepository,
} from "persistence";
import type { ParsedGeneratePayload } from "../../payload";
import {
  MarksDuties,
  MarksStates,
  type CheckpointDeltasInputs,
  type FetchedSpan,
  type GenerationOrigin,
  type PrefetchedSpan,
} from "../types";
import {
  checkComparison,
  recordComparisonStop,
  measureComparisonRequests,
  type RecordComparison,
} from "./comparison-measures";
import { getGenerationOrigin } from "../utils";
import { warnOnFailedCheck } from "./artifact-check";
import { isOutputCut, runGenerator } from "./errors";
import { readLockfileSummaries } from "./lockfile-summaries";
import { LockfileSpanKinds } from "./lockfile-summaries/types";
import {
  findCheckpointBrief,
  readSpanBaseRefs,
  resolveSpanBaseline,
} from "./revision-span";
import { dropStaleMarks, readMarksState, writeSpanMarks } from "./span-marks";

/**
 * Each distinct checkpoint SHA but the run's head. The revision span's key
 * comes first, so marks waiting on its shared delta land after one call.
 */
export async function listCheckpointBaselines(
  repo: TenantRepository,
  payload: ParsedGeneratePayload,
  revisionBaselineSha: string | undefined,
): Promise<string[]> {
  const { pullRequestId, headSha } = payload;
  const checkpoints = await repo.checkpoints.listForPullRequest(pullRequestId);
  const distinctShas = [
    ...new Set(checkpoints.map((checkpoint) => checkpoint.lastSubmittedSha)),
  ].filter((sha) => sha !== headSha);
  if (revisionBaselineSha === undefined) {
    return distinctShas;
  }
  const isRevisionKey = (sha: string) => sha === revisionBaselineSha;
  return [
    ...distinctShas.filter(isRevisionKey),
    ...distinctShas.filter((sha) => !isRevisionKey(sha)),
  ];
}

/**
 * Prewarm each checkpoint span in order: skip a delta stored under current marks, run
 * the size checks before model spend, write the delta, then its marks. A span too large
 * for its delta stores a skip record. A failed span aborts with its classification;
 * stored earlier spans survive for retry.
 */
export async function generateCheckpointDeltas(
  payload: ParsedGeneratePayload,
  inputs: Omit<CheckpointDeltasInputs, "measure"> & {
    measure: (baselineSha: string) => RecordComparison;
  },
): Promise<number> {
  let generated = 0;
  for (const baselineSha of inputs.baselineShas) {
    const scoped = { ...inputs, measure: inputs.measure(baselineSha) };
    // oxlint-disable-next-line no-await-in-loop -- spans run sequentially by design (one model call at a time)
    const wroteDelta = await warmCheckpointSpan(payload, scoped, baselineSha);
    if (wroteDelta) {
      generated += 1;
    }
  }
  return generated;
}

/**
 * True when the span got a generated Delta Brief this run. A stored delta
 * is kept only under marks written from the refs resolved now; otherwise
 * the delta is rewritten and the marks come after it. A key whose marks the
 * revision step withheld keeps its old refs: its delta is left as stored.
 */
async function warmCheckpointSpan(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  baselineSha: string,
): Promise<boolean> {
  const { locator, meta, priorBriefs, prevSpan } = inputs;
  const { headSha } = payload;
  const isWithheld =
    prevSpan?.baselineSha === baselineSha &&
    "marksDuty" in prevSpan &&
    prevSpan.marksDuty === MarksDuties.WITHHELD;
  if (isWithheld || (await isDeltaCurrent(payload, inputs, baselineSha))) {
    inputs.measure?.(isWithheld ? "withheld" : "reused");
    return false;
  }

  const span = await readCheckpointSpan(inputs, baselineSha);
  const baselineIndex =
    findCheckpointBrief(priorBriefs, baselineSha)?.headIndex ?? null;
  const spanRef: DeltaSpanRef = {
    locator,
    meta,
    baselineSha,
    headSha,
    baselineIndex,
    headIndex: inputs.briefHeadIndex,
  };
  const key = { pullRequestId: payload.pullRequestId, baselineSha, headSha };
  if ("unread" in span) {
    inputs.measure?.("upstream-refusal");
    // A span GitHub will not render has no marks; the record says why.
    if (span.diffTooLarge) {
      const baseline = resolveSpanBaseline(
        priorBriefs,
        baselineSha,
        inputs.baseSha,
      );
      const refs = readSpanBaseRefs(baseline, inputs.baseSha);
      await dropStaleMarks(inputs.store, key, refs);
      await writeDeltaSkip(
        payload,
        inputs,
        spanRef,
        DeltaSkipReasons.SPAN_TOO_LARGE,
      );
    }
    return false;
  }

  await dropStaleMarks(inputs.store, key, span.refs);
  const wroteDelta = await writeSpanDeltaRecord(payload, inputs, spanRef, span);
  await writeCheckpointMarks(payload, inputs, spanRef, span);
  inputs.measure?.("marks-ready");
  return wroteDelta;
}

/** The stored delta, kept when the key's marks were written from the refs resolved now. */
async function isDeltaCurrent(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  baselineSha: string,
): Promise<boolean> {
  const { store, priorBriefs, baseSha } = inputs;
  const { pullRequestId, headSha } = payload;
  const stored = await store.deltas.get(pullRequestId, baselineSha, headSha);
  if (stored === undefined) {
    return false;
  }
  const baseline = resolveSpanBaseline(priorBriefs, baselineSha, baseSha);
  const refs = readSpanBaseRefs(baseline, baseSha);
  const key = { pullRequestId, baselineSha, headSha };
  const state = await readMarksState(store, key, refs);
  return state === MarksStates.CURRENT;
}

/** The span's delta record: no change, a skip, or the generated Delta Brief (true). */
async function writeSpanDeltaRecord(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  spanRef: DeltaSpanRef,
  fetched: FetchedSpan,
): Promise<boolean> {
  const { filteredDiff, isUnchanged } = fetched.span;
  if (isUnchanged) {
    inputs.measure?.("unchanged");
    await writeDeltaUnchanged(payload, inputs, spanRef);
    return false;
  }
  const spanInput: DeltaInput = {
    ...spanRef,
    incrementalDiff: filteredDiff,
    revisionContext: {
      fullDiff: fetched.span.currentPrDiff ?? "",
      highlightSource: inputs.highlightResult
        ? {
            result: inputs.highlightResult,
            previousBase: fetched.refs.prevBase,
          }
        : undefined,
      fullDiff: inputs.fullDiff ?? "",
      sameBase: fetched.refs.prevBase === fetched.refs.newBase,
      unpairableFiles: [
        ...(fetched.span.evidenceExclusions ?? fetched.span.unpairableFiles),
        ...(fetched.span.syntheticFiles ?? []),
      ],
      unfilteredDiff: fetched.span.unfilteredDiff,
    },
  };
  return writeSpanDelta(payload, inputs, spanInput, fetched.refs);
}

/** No Delta Brief is owed where the PR's own change did not move: no charge, no call. */
async function writeDeltaUnchanged(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  spanRef: DeltaSpanRef,
): Promise<void> {
  const origin = await inputs.loadBriefOrigin();
  await writeDeltaRecord(payload, inputs, shapeDeltaUnchanged(spanRef), origin);
  inputs.log.info(
    "generate: checkpoint span unchanged; wrote the no-change record",
  );
}

/** The key's marks, right after its delta: the revision span's shared key included, same span and refs. */
async function writeCheckpointMarks(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  spanRef: DeltaSpanRef,
  fetched: FetchedSpan,
): Promise<void> {
  const marks = buildComparisonMarks(
    spanRef.headSha,
    spanRef.baselineSha,
    "checkpoint",
    spanRef.baselineIndex ?? null,
    fetched.span.filteredDiff,
  );
  await writeSpanMarks(
    inputs.store,
    payload.pullRequestId,
    marks,
    fetched.refs,
  );
}

/**
 * The span, reused when the revision step already read the same span this
 * run: never read it twice, never ask again for one GitHub refused. A span
 * that cannot be read for good must not sink the job: the brief is stored.
 */
async function readCheckpointSpan(
  inputs: CheckpointDeltasInputs,
  baselineSha: string,
): Promise<PrefetchedSpan> {
  const { prevSpan, priorBriefs, baseSha, log } = inputs;
  if (prevSpan?.baselineSha === baselineSha) {
    return prevSpan;
  }

  const baseline = resolveSpanBaseline(priorBriefs, baselineSha, baseSha);
  const read = await inputs.readSpan(baseline);
  if (read.ok) {
    const refs = readSpanBaseRefs(baseline, baseSha);
    const marksDuty = MarksDuties.OWN;
    return { baselineSha, span: read.value, refs, marksDuty };
  }
  const diffTooLarge = read.error.kind === PrSpanFailureKinds.TOO_LARGE;
  if (!diffTooLarge) {
    log.warn("generate: delta span unavailable; skipping");
  }
  return { baselineSha, unread: true, diffTooLarge };
}

/** Both size checks run before the supersession gate and the spend charge. */
async function writeSpanDelta(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  spanInput: DeltaInput,
  refs: SpanBaseRefs,
): Promise<boolean> {
  const { SPAN_TOO_LARGE, OUTPUT_CUT } = DeltaSkipReasons;
  const changed = countChangedLines(spanInput.incrementalDiff);
  const ratioHuge = isHugeSpan(
    changed,
    inputs.wholePrChangedLines,
    inputs.hugeSpanRatio,
  );
  if (ratioHuge) {
    inputs.measure?.(
      "ratio",
      readRatioProbe(
        spanInput.incrementalDiff,
        changed,
        inputs.defaultRatio,
        () => {
          const cached = inputs.loadContext.peek?.();
          if (!cached) {
            return undefined;
          }
          const { links, primaryTicket } = cached;
          return (
            readDeltaLimit({ ...spanInput, links, primaryTicket }) === undefined
          );
        },
      ),
    );
    await writeDeltaSkip(payload, inputs, spanInput, SPAN_TOO_LARGE);
    return false;
  }

  const { links, primaryTicket } = await inputs.loadContext();
  const promptInput: DeltaInput = { ...spanInput, links, primaryTicket };
  const limit = readDeltaLimit(promptInput);
  if (limit) {
    inputs.measure?.(limit);
    await writeDeltaSkip(payload, inputs, spanInput, SPAN_TOO_LARGE);
    return false;
  }

  // The summaries feed the package-source rule, never the prompt, so a
  // skipped span reads none.
  const lockfileSummaries = await readLockfileSummaries(
    inputs.source,
    spanInput.incrementalDiff,
    {
      kind: LockfileSpanKinds.REVISION,
      base: spanInput.baselineSha,
      head: spanInput.headSha,
      refs,
    },
    inputs.log,
    inputs.stops,
  );
  const deltaInput: DeltaInput = { ...promptInput, lockfileSummaries };

  await checkComparison(inputs, () => inputs.watch.assertCurrent());
  await checkComparison(inputs, () => inputs.chargeSpend());
  await inputs.watch.assertCurrent();
  await inputs.chargeSpend();
  if (deltaInput.revisionContext && inputs.watch.getObserved()) {
    deltaInput.revisionContext.highlightSource = undefined;
  }
  inputs.measure?.("dispatch");
  try {
    const delta = await runDeltaCall(deltaInput, inputs);
    if (delta === undefined) {
      await writeDeltaSkip(payload, inputs, spanInput, OUTPUT_CUT);
      inputs.measure?.("output-cut");
      return false;
    }

    const origin = getGenerationOrigin(delta.generation);
    await writeDeltaRecord(payload, inputs, delta, origin);
    inputs.measure?.("written");
    return true;
  } catch (error) {
    const stopped = inputs.stops.some((signal) => signal?.aborted);
    if (stopped) {
      recordComparisonStop(inputs, error);
    } else {
      inputs.measure?.("failed");
    }
    throw error;
  }
}

/** The generated Delta Brief, or undefined when its output hit the cap. */
async function runDeltaCall(
  deltaInput: DeltaInput,
  inputs: CheckpointDeltasInputs,
): Promise<DeltaBrief | undefined> {
  const { generator, effort, log } = inputs;
  try {
    return await runGenerator(
      () =>
        categorizeDelta(
          deltaInput,
          measureComparisonRequests(generator, inputs.measure),
          (message) => log.info(message),
          effort,
        ),
      log,
      GenerationKinds.DELTA,
      { outputCutIsSkip: true },
    );
  } catch (error) {
    if (isOutputCut(error)) {
      return undefined;
    }
    throw error;
  }
}

async function writeDeltaSkip(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  spanRef: DeltaSpanRef,
  reason: DeltaSkipReason,
): Promise<void> {
  const origin = await inputs.loadBriefOrigin();
  const record = shapeDeltaSkipped(spanRef, reason);
  await writeDeltaRecord(payload, inputs, record, origin);

  const fields = { reason };
  const message = "generate: checkpoint span too large for a delta";
  if (reason === DeltaSkipReasons.OUTPUT_CUT) {
    inputs.log.warn(`${message}: output cut at its cap`, fields);
    return;
  }
  inputs.log.info(message, fields);
}

async function writeDeltaRecord(
  payload: ParsedGeneratePayload,
  inputs: CheckpointDeltasInputs,
  body: StoredDelta,
  origin: GenerationOrigin,
): Promise<void> {
  const deltaCheck = checkDeltaForWrite(body);
  warnOnFailedCheck(deltaCheck, GenerationKinds.DELTA, inputs.log);

  await inputs.store.deltas.write({
    pullRequestId: payload.pullRequestId,
    baselineSha: body.baselineSha,
    headSha: body.headSha,
    ...origin,
    body: JSON.stringify(body),
    bodyVersion: STORED_BODY_VERSION,
  });
}
