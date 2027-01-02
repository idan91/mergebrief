import { useNavigate } from "@tanstack/react-router";

import type {
  BriefAddressSearch,
  BriefSearch,
  CompareOptionFlags,
} from "../../../../model/comparison/compare-state";
import { ComparisonBar } from "../ComparisonBar";

export interface ComparisonControlsProps {
  /** Compare availability at this brief. */
  availability: CompareOptionFlags;
  briefId: string;
  /** Resolved, normalized View/Compare state. */
  compareState: BriefSearch;
}

/** The linked lines stay on the page when View or Compare changes, so the link does too. */
function keepLink(
  prev: Pick<BriefAddressSearch, "l" | "diff">,
  next: BriefSearch,
): BriefAddressSearch {
  const kept: BriefAddressSearch = { ...next };
  if (prev.diff !== undefined) {
    kept.diff = prev.diff;
  }
  if (prev.l !== undefined) {
    kept.l = prev.l;
  }

  return kept;
}

/** The comparison bar on the local brief page, which writes its own URL. */
export function ComparisonControls({
  availability,
  briefId,
  compareState,
}: ComparisonControlsProps) {
  const navigate = useNavigate();

  return (
    <ComparisonBar
      availability={availability}
      compareState={compareState}
      onNavigate={(next) => {
        void navigate({
          to: "/briefs/$briefId",
          params: { briefId },
          search: (prev) => keepLink(prev, next),
        });
      }}
    />
  );
}
