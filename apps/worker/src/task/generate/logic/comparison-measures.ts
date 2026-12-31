import { createHash, randomUUID } from "node:crypto";
import { type readRatioProbe, type ComparisonLimit } from "brief-core";
import type { Generator } from "generators";
import {
  ClaimLostSignal,
  SpendCappedSignal,
  SupersededSignal,
} from "./run-signals";
import { resolveSpanBaseline } from "./revision-span";
import type { BriefRef, RunContext, SupersessionWatch } from "../types";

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
  | "transport-send"
  | "transport-response"
  | "transport-error"
  | "claim-lost"
  | "cancelled"
  | "superseded"
  | "capped"
  | "provider-send"
  | "provider-return"
  | "provider-error"
  | "marks-ready"
  | "marks-current"
  | "written"
  | "failed"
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
  permittedResultId?: string,
) => void;

interface ComparisonWatch {
  stops?: readonly (AbortSignal | undefined)[];
  watch: Pick<SupersessionWatch, "signal" | "getObserved">;
  measure?: RecordComparison | undefined;
}

export function recordComparisonStop(
  { watch, measure, stops }: ComparisonWatch,
  error: unknown,
) {
  const { signal } = watch;
  const aborted = [signal, ...(stops ?? [])].filter((stop) => stop?.aborted);
  const lost =
    error instanceof ClaimLostSignal ||
    aborted.some((stop) => stop?.reason instanceof ClaimLostSignal);
  const superseded =
    error instanceof SupersededSignal ||
    aborted.some((stop) => stop?.reason instanceof SupersededSignal) ||
    (signal.aborted && watch.getObserved());
  if (lost) {
    measure?.("claim-lost");
  } else if (superseded) {
    measure?.("superseded");
  } else if (
    error instanceof SpendCappedSignal ||
    aborted.some((stop) => stop?.reason instanceof SpendCappedSignal)
  ) {
    measure?.("capped");
  } else {
    measure?.(aborted.length ? "cancelled" : "failed");
  }
}

export async function checkComparison(
  context: ComparisonWatch,
  check: () => Promise<void>,
) {
  try {
    await check();
  } catch (error) {
    recordComparisonStop(context, error);
    throw error;
  }
}

export function measureComparisonRequests(
  generator: Generator,
  record: RecordComparison | undefined,
): Generator {
  if (!record) {
    return generator;
  }
  return {
    origin: (effort) => generator.origin(effort),
    generate: (request) =>
      generator.generate({
        ...request,
        observeTransport: record,
        runRequest: async (send) => {
          record("provider-send");
          try {
            const result = await (request.runRequest
              ? request.runRequest(send)
              : send());
            record("provider-return");
            return result;
          } catch (error) {
            record("provider-error");
            throw error;
          }
        },
      }),
  };
}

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
    let answer: string | undefined;
    return (stage, probe, permittedResultId) => {
      if (stage === "dispatch") {
        answer = permittedResultId;
      }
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
          permittedResultId: answer,
          availability: answer ? "verified" : "unknown",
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
