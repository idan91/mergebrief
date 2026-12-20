import type { CombinedSource } from "../evidence";

export interface CallerBlob extends CombinedSource {
  readonly blobSha: string;
}
