import type { BriefSessionFacts, FlagKey } from "brief-core/artifact";
import {
  DispositionDecisions,
  DispositionCarryStatuses,
} from "types/dispositions";
import type { CarriedDisposition } from "../carry-over";
import type { DispositionRow, ReviewSessionView } from "../review-session";
import type { ReviewState } from "./types";

function getFlagKey(flag: FlagKey): string {
  return JSON.stringify([flag.filePath, flag.attribute]);
}

export function countReceipt(
  view: ReviewSessionView,
  facts: BriefSessionFacts,
): ReviewState["receipt"] {
  const work = view.session ?? view.carried;
  const decisions = new Map<string, (DispositionRow | CarriedDisposition)[]>();
  for (const decision of work.dispositions) {
    const key = getFlagKey(decision);
    const matching = decisions.get(key);
    if (matching) {
      matching.push(decision);
    } else {
      decisions.set(key, [decision]);
    }
  }
  let addressed = 0;
  let dismissed = 0;
  for (const flag of facts.flags) {
    const key = getFlagKey(flag);
    const row = decisions
      .get(key)
      ?.findLast(
        (decision) =>
          decision.regionStart <= flag.regionEnd &&
          decision.regionEnd >= flag.regionStart,
      );
    if (!row) {
      continue;
    }
    if (
      row.carryStatus === DispositionCarryStatuses.REOPENED ||
      row.carryStatus === DispositionCarryStatuses.DROPPED
    ) {
      continue;
    }
    if (row.decision === DispositionDecisions.DISMISSED) {
      dismissed++;
    } else if (row.decision === DispositionDecisions.ADDRESSED) {
      addressed++;
    }
  }
  const open = facts.flags.length - addressed - dismissed;
  const chunks = facts.markableChunkCount;
  return { read: work.readMarks.length, chunks, addressed, dismissed, open };
}
