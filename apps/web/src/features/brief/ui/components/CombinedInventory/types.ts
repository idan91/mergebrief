import type { CombinedResult } from "contract";
import type { CombinedScope } from "../../../combined/types";
import type { BriefChunk } from "../../../model/types";
import type { GroupView, RiskFlag } from "../../../model/utils/view-model";

export interface InventoryDiff {
  readonly patches: ReadonlyMap<string, string>;
  readonly complete: boolean;
}

export interface InventoryFile {
  path: string;
  previousPath?: string;
  copied?: boolean;
  origin?: string | undefined;
  note?: string | undefined;
  useCount: number;
  chunks: InventoryChunk[];
  label: string;
  search: string;
}

export interface InventoryGroup {
  group: GroupView;
  additional: boolean;
  summary: string;
  label: string;
  search: string;
}

export interface Inventory {
  related?: { scope: CombinedScope; result: CombinedResult };
  files: InventoryFile[];
  groups: InventoryGroup[];
  overview: InventoryGroup[];
  flagsByOutcome: Map<string, RiskFlag[]>;
  complete: boolean;
}

export interface InventoryChunk {
  chunk: BriefChunk;
  flags: RiskFlag[];
  group: string;
  ranges: string;
}

export type InventoryResult = Pick<
  CombinedResult,
  "mergeBaseSha" | "headSha" | "answer"
>;
