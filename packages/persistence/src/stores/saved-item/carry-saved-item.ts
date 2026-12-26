import { isDeepStrictEqual } from "node:util";
import {
  SavedItemTargetKinds,
  SavedItemStatuses,
  type SavedItem,
} from "types/reviews";
import {
  followQuestion,
  type QuestionSource,
  type QuestionChain,
} from "./continuity";

export function carrySavedItem(
  item: SavedItem,
  chain: QuestionChain,
  sources: readonly QuestionSource[],
): SavedItem {
  let lastVerified = item.lastVerified;
  let changed = item.status === SavedItemStatuses.PREMISE_CHANGED;
  const original = sources[0];
  if (
    !original ||
    !isDeepStrictEqual(original.revision, lastVerified.revision) ||
    lastVerified.target.kind !== SavedItemTargetKinds.QUESTION ||
    !lastVerified.evidence.length
  ) {
    return { ...item, status: SavedItemStatuses.PROVISIONAL };
  }
  const ownsOriginal = lastVerified.evidence.every(
    (ref) => original.chunks.get(ref) === lastVerified.target.id,
  );
  if (!ownsOriginal) {
    return { ...item, status: SavedItemStatuses.PROVISIONAL };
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
    return { ...item, lastVerified, status: SavedItemStatuses.PROVISIONAL };
  }
  const status = changed
    ? SavedItemStatuses.PREMISE_CHANGED
    : SavedItemStatuses.VERIFIED;
  return { ...item, lastVerified, status };
}
