// Ranks a provider's stored models against typed text. Case and separators
// are ignored and words match in any order, so "gpt4o" finds gpt-4o and
// "opus claude" finds claude-opus-5-5. A few hundred rows at most: every
// model is scored on each call and nothing is indexed.
import {
  TYPO_EDITS_LONG_WORD,
  TYPO_EDITS_SHORT_WORD,
  TYPO_MIN_WORD_LENGTH,
  TYPO_TWO_EDITS_WORD_LENGTH,
} from "../consts";
import { MatchTiers, type MatchTier, type RankableModel } from "../types";
import { measureEditDistance } from "./edit-distance";

const SEPARATORS = /[^\p{L}\p{N}]+/u;

/** One searched text of a model: its words, and the same words run together. */
interface SearchedText {
  readonly words: readonly string[];
  readonly compact: string;
  /** Where each word starts in `compact`. */
  readonly wordStarts: readonly number[];
}

interface SearchedModel {
  readonly id: SearchedText;
  /** The id, then the display name where the provider gives one. */
  readonly texts: readonly SearchedText[];
  /** Every word of every text and each text run together, for typo matching. */
  readonly candidates: readonly string[];
}

interface Match {
  readonly tier: MatchTier;
  /** The edits its typo matches took; 0 for a strict match. */
  readonly edits: number;
}

interface Scored<Model> {
  readonly model: Model;
  readonly match: Match;
}

export interface RankedModels<Model> {
  readonly models: Model[];
  /** Whether the lead group opens the list: only an answer to no text keeps the groups. */
  readonly isGrouped: boolean;
}

/** The words of a text, lower-cased, with every separator dropped. */
function splitWords(text: string): string[] {
  const pieces = text.toLowerCase().split(SEPARATORS);
  return pieces.filter((piece) => piece !== "");
}

function toSearchedText(text: string): SearchedText {
  const words = splitWords(text);
  const wordStarts: number[] = [];
  let offset = 0;
  for (const word of words) {
    wordStarts.push(offset);
    offset += word.length;
  }
  return { words, compact: words.join(""), wordStarts };
}

function toSearchedModel(model: RankableModel): SearchedModel {
  const id = toSearchedText(model.id);
  const texts =
    model.displayName === undefined
      ? [id]
      : [id, toSearchedText(model.displayName)];
  const candidates = texts.flatMap((text) => [...text.words, text.compact]);
  return { id, texts, candidates: [...new Set(candidates)] };
}

function startsWord(text: SearchedText, typed: string): boolean {
  return text.wordStarts.some((start) => text.compact.startsWith(typed, start));
}

function matchWordStrictly(
  typed: string,
  texts: readonly SearchedText[],
): MatchTier | undefined {
  if (texts.some((text) => startsWord(text, typed))) {
    return MatchTiers.WORD_PREFIX;
  }
  const sitsAnywhere = texts.some((text) => text.compact.includes(typed));
  return sitsAnywhere ? MatchTiers.ANYWHERE : undefined;
}

function countAllowedEdits(typed: string): number {
  if (typed.length < TYPO_MIN_WORD_LENGTH) {
    return 0;
  }
  return typed.length < TYPO_TWO_EDITS_WORD_LENGTH
    ? TYPO_EDITS_SHORT_WORD
    : TYPO_EDITS_LONG_WORD;
}

/** The distance, or `undefined` when the lengths alone put it past `allowed`. */
function measureWithin(
  typed: string,
  candidate: string,
  allowed: number,
): number | undefined {
  const lengthGap = Math.abs(typed.length - candidate.length);
  if (lengthGap > allowed) {
    return undefined;
  }
  const distance = measureEditDistance(typed, candidate);
  return distance <= allowed ? distance : undefined;
}

/**
 * The fewest edits from a typed word to a candidate or to the candidate's
 * opening of the same length, so a typo in the start of a long word matches.
 */
function measureTypo(
  typed: string,
  candidate: string,
  allowed: number,
): number | undefined {
  const opening = candidate.slice(0, typed.length);
  const distances = [
    measureWithin(typed, candidate, allowed),
    measureWithin(typed, opening, allowed),
  ].filter((distance) => distance !== undefined);
  return distances.length === 0 ? undefined : Math.min(...distances);
}

function matchWordByTypo(
  typed: string,
  candidates: readonly string[],
): Match | undefined {
  const allowed = countAllowedEdits(typed);
  if (allowed === 0) {
    return undefined;
  }
  const distances = candidates
    .map((candidate) => measureTypo(typed, candidate, allowed))
    .filter((distance) => distance !== undefined);
  if (distances.length === 0) {
    return undefined;
  }
  return { tier: MatchTiers.TYPO, edits: Math.min(...distances) };
}

function matchWord(typed: string, searched: SearchedModel): Match | undefined {
  const strict = matchWordStrictly(typed, searched.texts);
  if (strict !== undefined) {
    return { tier: strict, edits: 0 };
  }
  return matchWordByTypo(typed, searched.candidates);
}

/** How a model matches every typed word, or `undefined` when one word matches nothing of it. */
function matchModel(
  searched: SearchedModel,
  typedWords: readonly string[],
): Match | undefined {
  const typed = typedWords.join("");
  if (searched.id.compact === typed) {
    return { tier: MatchTiers.EXACT_ID, edits: 0 };
  }
  if (searched.id.compact.startsWith(typed)) {
    return { tier: MatchTiers.ID_PREFIX, edits: 0 };
  }
  let tier: MatchTier = MatchTiers.WORD_PREFIX;
  let edits = 0;
  for (const typedWord of typedWords) {
    const match = matchWord(typedWord, searched);
    if (match === undefined) {
      return undefined;
    }
    // A model matches only as well as its worst word.
    if (match.tier > tier) {
      tier = match.tier;
    }
    edits += match.edits;
  }
  return { tier, edits };
}

function compareScored(
  left: Scored<RankableModel>,
  right: Scored<RankableModel>,
): number {
  if (left.match.tier !== right.match.tier) {
    return left.match.tier - right.match.tier;
  }
  if (left.match.edits !== right.match.edits) {
    return left.match.edits - right.match.edits;
  }
  return left.model.rank - right.model.rank;
}

function compareRank(left: RankableModel, right: RankableModel): number {
  return left.rank - right.rank;
}

/** The list as it opens: the lead group, then the rest, each in the provider's order. */
function arrangeOpening<Model extends RankableModel>(
  models: readonly Model[],
): Model[] {
  const ordered = models.toSorted(compareRank);
  const lead = ordered.filter((model) => model.isLead);
  const rest = ordered.filter((model) => !model.isLead);
  return [...lead, ...rest];
}

/**
 * The models typed text matches, best first: the exact id, an id that
 * starts with the text, a word that starts with it, then anywhere, and
 * after all of those the matches that take a typo. Ties keep the provider's
 * order. Text with no letter or digit in it answers the list as it opens.
 */
export function rankModels<Model extends RankableModel>(
  models: readonly Model[],
  text: string,
): RankedModels<Model> {
  const typedWords = splitWords(text);
  if (typedWords.length === 0) {
    return { models: arrangeOpening(models), isGrouped: true };
  }
  const scored: Scored<Model>[] = [];
  for (const model of models) {
    const match = matchModel(toSearchedModel(model), typedWords);
    if (match !== undefined) {
      scored.push({ model, match });
    }
  }
  const ranked = scored.toSorted(compareScored);
  return { models: ranked.map((entry) => entry.model), isGrouped: false };
}
