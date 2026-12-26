import { DiffViews, type DiffView } from "@web/components/DiffRows/types";
import {
  LastReviewUnavailableReasons,
  type LastReviewUnavailableReason,
} from "contract";
import { UnknownValues, type UnknownValue } from "@web/utils/open-enum/types";
import type { TFunction } from "i18next";
import type { TranslationKey } from "i18n";
import { CompareParams, type CompareParam } from "./types";

/**
 * @description The **View** control: `full` renders the whole Brief; `changes`
 * renders only the selected comparison span, the "Full Brief vs Changes
 * Only" axis.
 */
export type ViewParam = "full" | "changes";

export interface ResolvedBriefSearch extends BriefSearch {
  unavailable?: Exclude<CompareParam, typeof CompareParams.OFF>;
}

export interface BriefSearch {
  view: ViewParam;
  compare: CompareParam;
}

/**
 * Absent or unrecognized URL values read as the fresh-arrival default, the
 * full Brief with no comparison; selections persist for the session.
 */
export interface BriefSearchParams {
  view?: ViewParam;
  compare?: CompareParam;
  /** Rows unified or paired per hunk; absent means the viewer's default. */
  diff?: DiffView;
  /** Focus mode is on; absent means the page reads in full. */
  focus?: true;
}

/** The search params the Brief screen reads and writes on every route. */
export interface BriefAddressSearch extends BriefSearchParams {
  /** A chunk, or lines inside one, to land on; the screen parses it. */
  l?: string;
}

/**
 * Selectable options derived from ComparisonAvailability artifact ids.
 */
export interface CompareOptionFlags {
  previousBrief: boolean;
  lastReview: boolean;
}

export const PREVIOUS_BRIEF_UNAVAILABLE_TITLE_KEY: TranslationKey =
  "brief.compareTitles.previousBriefUnavailable";
export const LAST_REVIEW_UNAVAILABLE_TITLE_KEY: TranslationKey =
  "brief.compareTitles.lastReviewUnavailable";
export const LAST_REVIEW_PENDING_TITLE_KEY: TranslationKey =
  "brief.compareTitles.lastReviewPending";
export const LAST_REVIEW_BASELINE_UNAVAILABLE_TITLE_KEY: TranslationKey =
  "brief.compareTitles.lastReviewBaselineUnavailable";
const LAST_REVIEW_TOO_LARGE_TITLE_KEY: TranslationKey =
  "brief.compareTitles.lastReviewTooLarge";
export const LAST_REVIEW_REASON_UNKNOWN_TITLE_KEY: TranslationKey =
  "brief.compareTitles.lastReviewUnavailableReason";

const LAST_REVIEW_REASON_TITLE_KEYS: Record<
  LastReviewUnavailableReason | UnknownValue,
  TranslationKey
> = {
  [LastReviewUnavailableReasons.PENDING]: LAST_REVIEW_PENDING_TITLE_KEY,
  [LastReviewUnavailableReasons.BASELINE_UNAVAILABLE]:
    LAST_REVIEW_BASELINE_UNAVAILABLE_TITLE_KEY,
  [LastReviewUnavailableReasons.SPAN_TOO_LARGE]:
    LAST_REVIEW_TOO_LARGE_TITLE_KEY,
  [UnknownValues.UNKNOWN]: LAST_REVIEW_REASON_UNKNOWN_TITLE_KEY,
};

const PREVIOUS_BRIEF_REASON_TITLE_KEYS: Record<
  LastReviewUnavailableReason | UnknownValue,
  TranslationKey
> = {
  [LastReviewUnavailableReasons.PENDING]:
    "brief.compareTitles.previousBriefPending",
  [LastReviewUnavailableReasons.BASELINE_UNAVAILABLE]:
    "brief.compareTitles.previousBriefBaselineUnavailable",
  [LastReviewUnavailableReasons.SPAN_TOO_LARGE]:
    "brief.compareTitles.previousBriefTooLarge",
  [UnknownValues.UNKNOWN]: "brief.compareTitles.previousBriefUnavailableReason",
};

/**
 * Honest reason copy for a previous brief that EXISTS but whose span has no
 * marks. Distinct from `PREVIOUS_BRIEF_UNAVAILABLE_TITLE_KEY`, which covers a
 * revision with no previous brief at all.
 */
export function previousBriefUnavailableReasonTitle(
  t: TFunction,
  reason: LastReviewUnavailableReason | UnknownValue,
): string {
  return t(PREVIOUS_BRIEF_REASON_TITLE_KEYS[reason]);
}

/**
 * Honest reason copy for a checkpoint that EXISTS but cannot be compared.
 * Distinct from `LAST_REVIEW_UNAVAILABLE_TITLE_KEY`, which covers "never
 * submitted" (the field-absent case). A reason this bundle predates gets
 * the neutral line.
 */
export function lastReviewUnavailableReasonTitle(
  t: TFunction,
  reason: LastReviewUnavailableReason | UnknownValue,
): string {
  return t(LAST_REVIEW_REASON_TITLE_KEYS[reason]);
}

export function parseViewParam(value: unknown): ViewParam | undefined {
  return value === "full" || value === "changes" ? value : undefined;
}

export function parseDiffParam(value: unknown): DiffView | undefined {
  return value === DiffViews.UNIFIED || value === DiffViews.SPLIT
    ? value
    : undefined;
}

export function parseFocusParam(value: unknown): true | undefined {
  return value === true || value === "true" ? true : undefined;
}

/** Only a present param lands as a key; absent stays absent, never `undefined`. */
export function buildBriefSearchParams(
  view: ViewParam | undefined,
  compare: CompareParam | undefined,
  diff?: DiffView,
  focus?: true,
): BriefSearchParams {
  const search: BriefSearchParams = {};

  if (view !== undefined) {
    search.view = view;
  }
  if (compare !== undefined) {
    search.compare = compare;
  }
  if (diff !== undefined) {
    search.diff = diff;
  }
  if (focus !== undefined) {
    search.focus = focus;
  }

  return search;
}

export function parseCompareParam(value: unknown): CompareParam | undefined {
  return value === CompareParams.PREVIOUS_BRIEF ||
    value === CompareParams.LAST_REVIEW ||
    value === CompareParams.OFF
    ? value
    : undefined;
}

/** The Brief's four search keys as a URL or a routed search hands them over. */
export type RawBriefSearchParams = {
  readonly [Key in keyof BriefSearchParams]?: unknown;
};

/**
 * The four keys the Brief reads, each through its own vocabulary. A route
 * hands back the URL's raw value for a key its validator omitted, so each
 * route parses its routed search through here before the screen reads it.
 */
export function parseBriefSearchParams(
  search: RawBriefSearchParams,
): BriefSearchParams {
  return buildBriefSearchParams(
    parseViewParam(search.view),
    parseCompareParam(search.compare),
    parseDiffParam(search.diff),
    parseFocusParam(search.focus),
  );
}

/**
 * The screen's search vocabulary. Unrecognized or absent keys are omitted,
 * not defaulted, so the page can tell "nothing chosen yet" from a choice.
 */
export function parseBriefAddressSearch(
  search: Record<string, unknown>,
): BriefAddressSearch {
  const link = search["l"];
  const parsed: BriefAddressSearch = parseBriefSearchParams(search);

  if (typeof link === "string" && link.length > 0) {
    parsed.l = link;
  }

  return parsed;
}

/**
 * Last-review marks take precedence even when their Delta narrative failed.
 * Falling back to Previous Brief would silently change the selected baseline.
 */
export function defaultComparison(
  availability: CompareOptionFlags,
): CompareParam {
  if (availability.lastReview) {
    return CompareParams.LAST_REVIEW;
  }
  if (availability.previousBrief) {
    return CompareParams.PREVIOUS_BRIEF;
  }
  return CompareParams.OFF;
}

function isAvailable(
  compare: CompareParam,
  availability: CompareOptionFlags,
): boolean {
  if (compare === CompareParams.OFF) {
    return true;
  }
  if (compare === CompareParams.PREVIOUS_BRIEF) {
    return availability.previousBrief;
  }
  return availability.lastReview;
}

/**
 * User-editable URLs may name unavailable comparisons; normalize them to off.
 * Changes Only requires a comparison, falling back to full + off if none exists.
 */
export function normalizeBriefSearch(
  search: BriefSearch,
  availability: CompareOptionFlags,
): BriefSearch {
  const { compare } = search;
  if (!isAvailable(compare, availability)) {
    return { view: "full", compare: CompareParams.OFF };
  }

  if (search.view === "full") {
    return { view: "full", compare };
  }

  const activeCompare =
    compare === CompareParams.OFF ? defaultComparison(availability) : compare;
  if (activeCompare === CompareParams.OFF) {
    return { view: "full", compare: CompareParams.OFF };
  }
  return { view: "changes", compare: activeCompare };
}

/**
 * A fresh arrival reads the full Brief with no comparison, whoever arrives
 * and whatever baselines exist: a comparison is the reader's own pick. An
 * explicit selection is normalized against what is available.
 */
export function resolveBriefSearch(
  params: BriefSearchParams,
  availability: CompareOptionFlags,
): ResolvedBriefSearch {
  const view = params.view ?? "full";
  const compare = params.compare ?? CompareParams.OFF;
  const resolved = normalizeBriefSearch({ view, compare }, availability);
  const missing = compare !== CompareParams.OFF && resolved.compare !== compare;
  return missing ? { ...resolved, unavailable: compare } : resolved;
}

/** Next normalized state after the user picks a View, from the current state. */
export function withView(
  current: BriefSearch,
  view: ViewParam,
  availability: CompareOptionFlags,
): BriefSearch {
  return normalizeBriefSearch({ view, compare: current.compare }, availability);
}

/** Next normalized state after the user picks a Compare option. */
export function withCompare(
  current: BriefSearch,
  compare: CompareParam,
  availability: CompareOptionFlags,
): BriefSearch {
  return normalizeBriefSearch({ view: current.view, compare }, availability);
}

/** Whether a Compare option is selectable for the current availability. */
export function isCompareAvailable(
  compare: CompareParam,
  availability: CompareOptionFlags,
): boolean {
  return isAvailable(compare, availability);
}

/** Short, honest reason a Compare option is disabled. */
export function compareUnavailableTitle(
  t: TFunction,
  compare: Exclude<CompareParam, typeof CompareParams.OFF>,
): string {
  return t(
    compare === CompareParams.PREVIOUS_BRIEF
      ? PREVIOUS_BRIEF_UNAVAILABLE_TITLE_KEY
      : LAST_REVIEW_UNAVAILABLE_TITLE_KEY,
  );
}

/**
 * A default leaves a written URL: a bare one reads the full Brief with no
 * comparison. `diff` leaves when it names the viewer's stored preference.
 */
export function stripDefaultSearch(
  params: BriefSearchParams,
  storedDiff: DiffView,
): BriefSearchParams {
  const kept: BriefSearchParams = {};

  if (params.view !== undefined && params.view !== "full") {
    kept.view = params.view;
  }
  if (params.compare !== undefined && params.compare !== CompareParams.OFF) {
    kept.compare = params.compare;
  }
  if (params.diff !== undefined && params.diff !== storedDiff) {
    kept.diff = params.diff;
  }

  return kept;
}
