import { randomUUID } from "node:crypto";
import { type readRatioProbe, type ComparisonLimit } from "brief-core";
import type { BriefRef, RunContext } from "../types";

type ComparisonStage =
  | ComparisonLimit
  | "dispatch"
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
  delta: RecordComparison;
}

export function createComparisonMeasures(
  context: RunContext,
  brief: BriefRef,
  checkpoints: number,
): ComparisonMeasures {
  const { run, log, prInfo } = context;
  const invocationId = randomUUID();
  const started = run.comparisonStart ?? performance.now();
  function recorder(kind: "narrative" | "delta"): RecordComparison {
    return (stage, probe) => {
      try {
        log.info("comparison stage", {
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
          readyMs: run.briefReadyMs,
          generatorInvocations: run.providerCalls,
          automatic: run.explanationPhase ?? "unknown",
        });
      } catch {
        // Telemetry must never affect a claim or a spend decision.
      }
    };
  }
  return { narrative: recorder("narrative"), delta: recorder("delta") };
}
