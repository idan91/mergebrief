import { CombinedChangeTypes, type CombinedChangeType } from "types/combined";

/** `fix:` or `feat(area)!:`, after any `[TICKET-1]` in front of it. */
const TITLE_PREFIX = /^\s*(?:\[[^\][]*\]\s*)*([a-z]+)(?:\([^()]*\))?!?:/iu;

const PREFIX_TYPES: ReadonlyMap<string, CombinedChangeType> = new Map([
  ["fix", CombinedChangeTypes.BUG_FIX],
  ["bugfix", CombinedChangeTypes.BUG_FIX],
  ["hotfix", CombinedChangeTypes.BUG_FIX],
  ["feat", CombinedChangeTypes.FEATURE],
  ["feature", CombinedChangeTypes.FEATURE],
  ["refactor", CombinedChangeTypes.REFACTOR],
  ["docs", CombinedChangeTypes.DOCUMENTATION],
  ["build", CombinedChangeTypes.CHORE],
  ["chore", CombinedChangeTypes.CHORE],
  ["ci", CombinedChangeTypes.CHORE],
  ["style", CombinedChangeTypes.CHORE],
  ["test", CombinedChangeTypes.CHORE],
]);

/** The kind of change the author named in the title. */
export function readTitleType(title: string): CombinedChangeType | undefined {
  const prefix = TITLE_PREFIX.exec(title)?.[1] ?? "";
  return PREFIX_TYPES.get(prefix.toLowerCase());
}
