// A run's provider and model, between a row's two nullable columns and the
// `RunModel` a caller holds.
import type { RunModel } from "types/generations";

/** The two columns as a row holds them. */
export interface RunModelColumns {
  readonly provider: string | null;
  readonly model: string | null;
}

/** What a writer stamps on its row: no model is stored as null. */
export function getRunModelColumns(runModel: RunModel): RunModelColumns {
  return { provider: runModel.provider, model: runModel.model ?? null };
}

/** `undefined` for a row that names no provider, as the previous release wrote it. */
export function shapeRunModel(row: RunModelColumns): RunModel | undefined {
  if (row.provider === null) {
    return undefined;
  }
  if (row.model === null) {
    return { provider: row.provider };
  }
  return { provider: row.provider, model: row.model };
}
