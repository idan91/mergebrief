import type { Brief } from "brief-core/types";

export interface CaseRunResult {
  briefs: Brief[];
  /** 1-based run number that produced `briefs[i]`: briefs skip failed
   * runs, so index+1 lies about origin the moment any run fails. */
  runNumbers: number[];
  generationFailures: number;
  failureMessages: string[];
}

/**
 * Serial by design: runs share the provider's prompt cache and a failure
 * storm should stop costing money at the point someone can Ctrl-C.
 */
export async function runCase(
  generate: () => Promise<Brief>,
  runs: number,
): Promise<CaseRunResult> {
  const briefs: Brief[] = [];
  const runNumbers: number[] = [];
  const failureMessages: string[] = [];
  for (let run = 1; run <= runs; run++) {
    try {
      // oxlint-disable-next-line no-await-in-loop -- serial by design (see module doc)
      briefs.push(await generate());
      runNumbers.push(run);
    } catch (error) {
      failureMessages.push(
        `run ${run}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return {
    briefs,
    runNumbers,
    generationFailures: failureMessages.length,
    failureMessages,
  };
}
