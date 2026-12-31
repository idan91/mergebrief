import { createHash, randomUUID } from "node:crypto";
import { type readRatioProbe, type ComparisonLimit } from "brief-core";
import { resolveSpanBaseline } from "./revision-span";
import type { BriefRef, RunContext } from "../types";

/** The database starts the hold no later than the write acknowledgement. */
export function calculateVisibilityBound(
  writtenAt: number,
  holdMs: number | undefined,
  openedBy: number,
): number {
  const deadline = writtenAt + (holdMs ?? 0);
  return Math.min(deadline, openedBy);
}

type ComparisonStage =
  | ComparisonLimit
  | "dispatch"
  | "marks-ready"
  | "marks-current"
  | "written"
  | "failed"
  | "stopped"
  | "reused"
  | "withheld"
  | "disabled"
  | "unchanged"
  | "ratio"
  | "upstream-refusal"
  | "output-cut";

export type RecordComparison = (
  stage: ComparisonStage,
  probe?: ReturnType<typeof readRatioProbe>,
) => void;

interface ComparisonMeasures {
  narrative: RecordComparison;
  delta: (baselineSha: string) => RecordComparison;
}

export function createComparisonMeasures(
  context: RunContext,
  brief: BriefRef,
  checkpoints: number,
): ComparisonMeasures {
  const { run, log, prInfo } = context;
  const invocationId = randomUUID();
  const started = run.comparisonStart ?? performance.now();
  function createRecorder(
    kind: "narrative" | "delta",
    baselineSha: string | undefined,
  ): RecordComparison {
    let spanId: string | undefined;
    return (stage, probe) => {
      try {
        if (!spanId && baselineSha) {
          const baseline = resolveSpanBaseline(
            context.priorBriefs,
            baselineSha,
            prInfo.baseSha,
          );
          const endpoints = [
            String(context.payload.pullRequestId),
            baseline.baseSha,
            baselineSha,
            prInfo.baseSha,
            context.payload.headSha,
          ];
          spanId = createHash("sha256")
            .update(JSON.stringify(endpoints))
            .digest("hex");
        }
        log.info("comparison stage", {
          spanId,
          evt: "comparison.stage",
          invocationId,
          kind,
          stage,
          probe,
          checkpoints,
          briefId: String(brief.id),
          runId: run.runId,
          attempt: run.attempt,
          merged: prInfo.merged,
          source: context.existingBrief ? "stored" : "fresh",
          elapsedMs: Math.round(performance.now() - started),
          visibleByMs: run.briefVisibleByMs,
          generatorInvocations: run.providerCalls,
          automatic: run.explanationPhase ?? "unknown",
        });
      } catch {
        // Telemetry must never affect a claim or a spend decision.
      }
    };
  }
  return {
    narrative: createRecorder("narrative", context.prevBrief?.headSha),
    delta: (baseline) => createRecorder("delta", baseline),
  };
}
