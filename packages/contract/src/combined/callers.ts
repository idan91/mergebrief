import type { FileRangeView } from "../file-range";
import type { ValueOf } from "types/utils";

type CallerRange = Pick<FileRangeView, "path" | "ref" | "from" | "to">;

interface ExportValue extends CallerRange {
  readonly value: number;
}

export interface ChangedExport {
  readonly symbol: string;
  readonly before: ExportValue;
  readonly after: ExportValue;
}

export interface VerifiedCaller extends ChangedExport {
  readonly use: CallerRange;
}

export const CallerGaps = {
  UNAVAILABLE: "unavailable",
  UNVERIFIED: "unverified",
  UNSUPPORTED: "unsupported",
  TRUNCATED: "truncated",
  AMBIGUOUS: "ambiguous",
} as const;
export type CallerGap = ValueOf<typeof CallerGaps>;

export interface RelatedCode {
  readonly callers: readonly VerifiedCaller[];
  readonly gaps: readonly CallerGap[];
}
