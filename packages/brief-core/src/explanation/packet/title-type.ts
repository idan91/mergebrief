import {
  ExplanationChangeTypes,
  type ExplanationChangeType,
} from "types/explanation";

/** `fix:` or `feat(area)!:`, after any `[TICKET-1]` in front of it. */
const TITLE_PREFIX = /^\s*(?:\[[^\][]*\]\s*)*([a-z]+)(?:\([^()]*\))?!?:/iu;

const PREFIX_TYPES: ReadonlyMap<string, ExplanationChangeType> = new Map([
  ["fix", ExplanationChangeTypes.BUG_FIX],
  ["bugfix", ExplanationChangeTypes.BUG_FIX],
  ["hotfix", ExplanationChangeTypes.BUG_FIX],
  ["feat", ExplanationChangeTypes.FEATURE],
  ["feature", ExplanationChangeTypes.FEATURE],
  ["refactor", ExplanationChangeTypes.REFACTOR],
  ["docs", ExplanationChangeTypes.DOCUMENTATION],
  ["build", ExplanationChangeTypes.CHORE],
  ["chore", ExplanationChangeTypes.CHORE],
  ["ci", ExplanationChangeTypes.CHORE],
  ["style", ExplanationChangeTypes.CHORE],
  ["test", ExplanationChangeTypes.CHORE],
]);

/** The kind of change the author named in the title. */
export function readTitleType(
  title: string,
): ExplanationChangeType | undefined {
  const prefix = TITLE_PREFIX.exec(title)?.[1] ?? "";
  return PREFIX_TYPES.get(prefix.toLowerCase());
}
