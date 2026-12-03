import type { BriefChunkSize } from "@web/utils/diffTokens/types";
import type { ChangedFilesTotals } from "../changed-files/types";

/** The reader's own toggles by file path; a file absent here follows the default. */
export type OpenByPath = Readonly<Record<string, boolean>>;

/** What the list knows about a PR's files before it draws one row. */
export interface ChangedFilesSummary {
  readonly totals: ChangedFilesTotals;
  /** The deepest folder every file sits under, empty when they share none. */
  readonly root: string;
  /** The most lines one file changes: the change bar that fills its track. */
  readonly largestChange: number;
  readonly chunkSizes: BriefChunkSize[];
  readonly opensByDefault: boolean;
}
