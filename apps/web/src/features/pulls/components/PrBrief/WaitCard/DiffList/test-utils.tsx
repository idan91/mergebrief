import { useRef } from "react";

import type { Span } from "../../../../utils/briefRouteState";
import { useFilesReading } from "../files-reading/useFilesReading";
import { DiffList } from ".";

export interface SpanDiffListProps {
  repoId: string;
  prNumber: number;
  span: Span;
}

/** The list alone over a PR span's files, read the way the wait page reads them. */
export function SpanDiffList({ repoId, prNumber, span }: SpanDiffListProps) {
  const barRef = useRef<HTMLElement>(null);
  const reading = useFilesReading({
    repoId,
    prNumber,
    span,
    barRef,
    diffSearch: undefined,
    clearDiffParam: undefined,
  });

  return <DiffList reading={reading} />;
}
