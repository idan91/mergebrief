// Phase 6: delta bodies, verbatim: the "your last review" compare content.
import { STORED_BODY_VERSION } from "brief-core/artifact";
import { UNKNOWN_ORIGIN } from "../consts";
import { DeltaMetaSchema } from "../schemas";
import type { IngestRun, PullRequestRowsByKey } from "../types";
import { buildPrKey, readArtifactFile, throwFileError } from "../utils";

export async function writeDeltas(
  run: IngestRun,
  deltaNames: readonly string[],
  prRows: PullRequestRowsByKey,
): Promise<number> {
  let deltaCount = 0;

  for (const name of deltaNames) {
    const { body, json } = await readArtifactFile(run.dir, name);
    const meta = DeltaMetaSchema.safeParse(json);
    if (!meta.success) {
      return throwFileError(name, "delta body missing its metadata slice");
    }

    const row = prRows.get(buildPrKey(meta.data.pr.repo, meta.data.pr.number));
    if (row === undefined) {
      run.skipped.push(name);
      run.log(`skip ${name}: no ingested pull request for its delta`);
      continue;
    }

    const origin = meta.data.generation ?? UNKNOWN_ORIGIN;
    await run.store.deltas.write({
      pullRequestId: row.id,
      baselineSha: meta.data.baselineSha,
      headSha: meta.data.headSha,
      provider: origin.provider,
      model: origin.model,
      effort: origin.effort,
      bodyVersion: STORED_BODY_VERSION,
      body,
    });

    deltaCount += 1;
    run.log(`delta ${name}`);
  }

  return deltaCount;
}
