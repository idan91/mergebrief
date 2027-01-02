import type { RevisionChangeFile } from "brief-core";
import type { Brief } from "brief-core/types";
import type { PropertyScore } from "./verdicts";

/** One mechanical predicate over what a run produced: a Brief, a revision pair, a narrative or a delta. */
export interface ScoredProperty<Run> {
  /** Stable id, the baseline join key. Kebab-case, unique per case. */
  id: string;
  /** Human line for the report: what the property asserts. */
  description: string;
  /** `changedFiles` is the case diff's changed lines per file, for a property that compares claims to them. */
  check(run: Run, changedFiles?: readonly RevisionChangeFile[]): boolean;
}

/**
 * A property over a parsed Brief. Properties anchor on run-stable facts,
 * group counts, file→group bindings, order relations, attribute firings,
 * never on chunk boundaries, which are model output.
 */
export type EvalProperty = ScoredProperty<Brief>;

/** The run argument cannot be checked at runtime; a case's expected.ts owns that. */
export function isScoredProperty<Run>(
  value: unknown,
): value is ScoredProperty<Run> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "id") === "string" &&
    typeof Reflect.get(value, "description") === "string" &&
    typeof Reflect.get(value, "check") === "function"
  );
}

export interface ScoredRuns {
  /** Property id → pass count over the scored runs. */
  scores: Map<string, PropertyScore>;
  /** Predicate-failure notes (a throwing property = fail + note). */
  notes: string[];
}

export function findDuplicateId(
  properties: readonly { id: string }[],
): string | undefined {
  const seen = new Set<string>();
  for (const property of properties) {
    if (seen.has(property.id)) {
      return property.id;
    }
    seen.add(property.id);
  }
  return undefined;
}

/**
 * Score every property against every run; `runNumbers[i]` is the run
 * that produced `runs[i]`, since a failed run leaves a gap. A throwing
 * predicate is a FAIL with a note, visible, never a crash (one bad property
 * must not cost a 25-generation invocation) and never a silent pass.
 */
export function scoreRuns<Run>(
  properties: readonly ScoredProperty<Run>[],
  runs: readonly Run[],
  runNumbers: readonly number[],
  changedFiles?: readonly RevisionChangeFile[],
): ScoredRuns {
  const duplicate = findDuplicateId(properties);
  if (duplicate !== undefined) {
    throw new Error(`duplicate property id "${duplicate}"`);
  }

  const scores = new Map<string, PropertyScore>();
  const notes: string[] = [];

  for (const property of properties) {
    const scored = scoreProperty(property, runs, runNumbers, changedFiles);
    notes.push(...scored.notes);
    scores.set(property.id, { passes: scored.passes, runs: runs.length });
  }

  return { scores, notes };
}

/** One property over every run: a throwing check is a fail plus a note. */
function scoreProperty<Run>(
  property: ScoredProperty<Run>,
  runs: readonly Run[],
  runNumbers: readonly number[],
  changedFiles: readonly RevisionChangeFile[] | undefined,
): { passes: number; notes: string[] } {
  let passes = 0;
  const notes: string[] = [];

  for (const [runIndex, run] of runs.entries()) {
    try {
      if (property.check(run, changedFiles)) {
        passes += 1;
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      notes.push(
        `property "${property.id}" threw on run ${runNumbers[runIndex]}: ${reason} (counted as fail)`,
      );
    }
  }

  return { passes, notes };
}
