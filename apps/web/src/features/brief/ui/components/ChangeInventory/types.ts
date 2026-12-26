import type { ExplanationResult } from "contract";
import type { BriefChunk } from "../../../model/types";
import type { GroupView, RiskFlag } from "../../../model/utils/view-model";

/** One change group's part of a file, reached through its first chunk there. */
export interface InventoryFileGroup {
  id: string;
  ordinal: number;
  title: string;
  chunkId: string;
}

export interface InventoryFile {
  path: string;
  previousPath?: string;
  copied?: boolean;
  origin?: string | undefined;
  note?: string | undefined;
  label: string;
  name: string;
  folder: string;
  search: string;
  chunks: BriefChunk[];
  groups: InventoryFileGroup[];
  added: number;
  deleted: number;
}

export interface Inventory {
  files: InventoryFile[];
  groups: readonly GroupView[];
  flagsByOutcome: Map<string, RiskFlag[]>;
  complete: boolean;
}

export type InventoryResult = Pick<
  ExplanationResult,
  "mergeBaseSha" | "headSha" | "answer"
>;
