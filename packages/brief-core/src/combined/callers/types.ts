import type { CombinedSource } from "../evidence";

export interface CallerBlob extends CombinedSource {
  readonly blobSha: string;
}

export interface CallerIndex {
  readonly ref: string;
  readonly paths: readonly string[];
  readonly truncated: boolean;
}

export type ReadCallerBlob = (
  ref: string,
  path: string,
) => Promise<CallerBlob | undefined>;
