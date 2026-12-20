import { isDeepStrictEqual } from "node:util";
import {
  ReviewPlanTargetKinds,
  ReviewPlanStatuses,
  type ReviewPlan,
} from "types/reviews";
import {
  followQuestion,
  type QuestionSource,
  type QuestionChain,
} from "./continuity";

export function carryPlan(
  plan: ReviewPlan,
  chain: QuestionChain,
  sources: readonly QuestionSource[],
): ReviewPlan {
  let lastVerified = plan.lastVerified;
  let changed = plan.status === ReviewPlanStatuses.PREMISE_CHANGED;
  const original = sources[0];
  if (
    !original ||
    !isDeepStrictEqual(original.revision, lastVerified.revision) ||
    lastVerified.target.kind !== ReviewPlanTargetKinds.QUESTION ||
    !lastVerified.evidence.length
  ) {
    return { ...plan, status: ReviewPlanStatuses.PROVISIONAL };
  }
  const ownsOriginal = lastVerified.evidence.every(
    (ref) => original.chunks.get(ref) === lastVerified.target.id,
  );
  if (!ownsOriginal) {
    return { ...plan, status: ReviewPlanStatuses.PROVISIONAL };
  }
  for (const source of sources.slice(1)) {
    const target = followQuestion(lastVerified, source);
    if (!target) {
      break;
    }
    if (!isDeepStrictEqual(target.assumptions, lastVerified.assumptions)) {
      changed = true;
    }
    lastVerified = target;
  }
  if (lastVerified.revision.headIndex !== chain.end) {
    return { ...plan, lastVerified, status: ReviewPlanStatuses.PROVISIONAL };
  }
  const status = changed
    ? ReviewPlanStatuses.PREMISE_CHANGED
    : ReviewPlanStatuses.VERIFIED;
  return { ...plan, lastVerified, status };
}
