import { createHash } from "node:crypto";
import {
  GitHubAccountTypes,
  TRUSTED_AUTHOR_ASSOCIATIONS,
  type SubmittedReview,
} from "github";
import { matchesAnyGlob } from "brief-core/path-matching";
import type { Logger } from "logging";
import {
  type EffectiveTriggerConditions,
  type NameListSetting,
  type SizeBounds,
  type EffectiveCondition,
  type TriggerConditionSetting,
  type TriggerConditionValues,
} from "generators/trigger-conditions";
import {
  ExcludedConditionKinds,
  SizeBoundSides,
  SizeMeasures,
  TriggerConditionKinds,
  UnmetConditionKinds,
  type SizeBoundSide,
  type SizeMeasure,
  type TriggerConditionKind,
  type TriggerConditionSetter,
  type UnmetCondition,
  type UnmetPlainCondition,
} from "types/trigger-conditions";
import type { Mutable } from "types/utils";

import { checkBots } from "./bots";
import { checkCi } from "./ci";
import {
  type ConditionFacts,
  type KindCheck,
  type KindCheckInput,
} from "./types";
import { isKindConfigured, listSettings } from "./utils";

type KindChecks = {
  readonly [Kind in TriggerConditionKind]?: KindCheck<Kind>;
};

interface KindSetting<Kind extends TriggerConditionKind> {
  readonly kind: Kind;
  readonly value: TriggerConditionValues[Kind];
}

type PathsSetting = KindSetting<typeof TriggerConditionKinds.PATHS>;
type LabelsSetting = KindSetting<typeof TriggerConditionKinds.LABELS>;

/** The stamps a run writes for the sticky conditions it saw met by evidence, not by a stamp. */
export interface OwedStamps {
  readonly reviewRequested: boolean;
  /** The current `paths` globs' digest, when a changed path matched them. */
  readonly pathsDigest?: string;
}

interface MissedBound {
  readonly side: SizeBoundSide;
  readonly limit: number;
}

const REGEX_SYNTAX_PATTERN = /[\\^$.*+?()[\]{}|/]/g;
const OPENS_ON_WORD_PATTERN = /^[\p{L}\p{N}_]/u;
const CLOSES_ON_WORD_PATTERN = /[\p{L}\p{N}_]$/u;
const NOT_AFTER_WORD = "(?<![\\p{L}\\p{N}_])";
const NOT_BEFORE_WORD = "(?![\\p{L}\\p{N}_])";
const OPENS_WITHOUT_SPACES_PATTERN =
  /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;
const CLOSES_WITHOUT_SPACES_PATTERN =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]$/u;

function checkReadyForReview({
  setBy,
  facts,
}: KindCheckInput<
  typeof TriggerConditionKinds.READY_FOR_REVIEW
>): UnmetPlainCondition[] {
  if (!facts.draft) {
    return [];
  }
  return [{ kind: TriggerConditionKinds.READY_FOR_REVIEW, setBy }];
}

function checkNever({
  setBy,
}: KindCheckInput<typeof TriggerConditionKinds.NEVER>): UnmetPlainCondition[] {
  return [{ kind: TriggerConditionKinds.NEVER, setBy }];
}

/** Both bounds are inclusive. */
function findMissedBounds(bounds: SizeBounds, actual: number): MissedBound[] {
  const missed: MissedBound[] = [];
  const belowMin = bounds.min !== undefined && actual < bounds.min;
  const aboveMax = bounds.max !== undefined && actual > bounds.max;
  if (belowMin) {
    missed.push({ side: SizeBoundSides.MIN, limit: bounds.min });
  }
  if (aboveMax) {
    missed.push({ side: SizeBoundSides.MAX, limit: bounds.max });
  }
  return missed;
}

function listMissedSizeBounds(
  measure: SizeMeasure,
  input: KindCheckInput<typeof TriggerConditionKinds.SIZE>,
): UnmetPlainCondition[] {
  const bounds = input.value[measure];
  if (bounds === undefined) {
    return [];
  }

  const actual = input.facts.sizes[measure];
  return findMissedBounds(bounds, actual).map(({ side, limit }) => ({
    kind: TriggerConditionKinds.SIZE,
    setBy: input.setBy,
    measure,
    side,
    limit,
    actual,
  }));
}

/** One item per missed bound, in changedLines, additions, deletions order whatever the YAML lists. */
function checkSize(
  input: KindCheckInput<typeof TriggerConditionKinds.SIZE>,
): UnmetPlainCondition[] {
  const measures = Object.values(SizeMeasures);
  return measures.flatMap((measure) => listMissedSizeBounds(measure, input));
}

/**
 * A bot's review is a tool's and the author's own is no reviewer's. Only
 * invited people see a private repository, so any other review there counts;
 * elsewhere only a trusted association does. The api's permission read for
 * an untrusted one is not made here: its review webhook stamps that reviewer.
 */
function isTeamReview(review: SubmittedReview, facts: ConditionFacts): boolean {
  if (review.authorType === GitHubAccountTypes.BOT) {
    return false;
  }
  const byAuthor =
    review.authorLogin !== undefined &&
    review.authorLogin === facts.authorLogin;
  if (byAuthor) {
    return false;
  }
  if (facts.repoPrivate) {
    return true;
  }
  const association = review.authorAssociation;
  return (
    association !== undefined && TRUSTED_AUTHOR_ASSOCIATIONS.has(association)
  );
}

/** A pending request, or a team member's review after GitHub dropped theirs. */
function isReviewRequestSeen(facts: ConditionFacts): boolean {
  if (facts.pendingReviewRequests > 0) {
    return true;
  }
  return facts.reports.reviews.some((review) => isTeamReview(review, facts));
}

function checkReviewRequested({
  setBy,
  facts,
}: KindCheckInput<
  typeof TriggerConditionKinds.REVIEW_REQUESTED
>): UnmetPlainCondition[] {
  const stamped = facts.stamps.reviewRequestedMetAt !== undefined;
  if (stamped || isReviewRequestSeen(facts)) {
    return [];
  }
  return [{ kind: TriggerConditionKinds.REVIEW_REQUESTED, setBy }];
}

/** GitHub refuses two labels whose names differ only by case, so case never tells two apart. */
function foldLabelCase(label: string): string {
  return label.toLowerCase();
}

/**
 * The include entries a held reason asks for: one that exclude rules out
 * would only hold the push again. All of them, as configured, when exclude
 * rules out every one, since no pull request can then meet the condition.
 */
function listAskedNames(
  include: readonly string[],
  isRuledOut: (name: string) => boolean,
): readonly string[] {
  const asked = include.filter((name) => !isRuledOut(name));
  return asked.length === 0 ? include : asked;
}

function checkLabels({
  value,
  setBy,
  facts,
}: KindCheckInput<typeof TriggerConditionKinds.LABELS>): UnmetPlainCondition[] {
  const carried = new Set(facts.labels.map(foldLabelCase));
  const listCarried = (labels: readonly string[]) =>
    labels.filter((label) => carried.has(foldLabelCase(label)));
  const { include, exclude } = value;
  const missing = include.length > 0 && listCarried(include).length === 0;
  const excluded = listCarried(exclude);

  const unmet: UnmetPlainCondition[] = [];
  if (missing) {
    const forbidden = new Set(exclude.map(foldLabelCase));
    const labels = listAskedNames(include, (label) =>
      forbidden.has(foldLabelCase(label)),
    );
    unmet.push({ kind: TriggerConditionKinds.LABELS, setBy, labels });
  }
  if (excluded.length > 0) {
    unmet.push({
      kind: ExcludedConditionKinds.EXCLUDED_LABELS,
      setBy,
      labels: excluded,
    });
  }
  return unmet;
}

/**
 * A keyword matches as a whole word, ignoring case: an edge that is a letter,
 * digit or underscore must not continue into one, so `wip` misses `Wipe`.
 * An edge in a script written without spaces (Han, kana, Thai and kin) has
 * no word boundary to find, so it matches anywhere.
 */
function buildKeywordPattern(keyword: string): RegExp {
  const escaped = keyword.replace(REGEX_SYNTAX_PATTERN, "\\$&");
  const guardsStart =
    OPENS_ON_WORD_PATTERN.test(keyword) &&
    !OPENS_WITHOUT_SPACES_PATTERN.test(keyword);
  const guardsEnd =
    CLOSES_ON_WORD_PATTERN.test(keyword) &&
    !CLOSES_WITHOUT_SPACES_PATTERN.test(keyword);
  const before = guardsStart ? NOT_AFTER_WORD : "";
  const after = guardsEnd ? NOT_BEFORE_WORD : "";
  return new RegExp(`${before}${escaped}${after}`, "iu");
}

function isKeywordInTitle(keyword: string, title: string): boolean {
  const pattern = buildKeywordPattern(keyword);
  return pattern.test(title);
}

function checkTitleKeywords({
  value,
  setBy,
  facts,
}: KindCheckInput<
  typeof TriggerConditionKinds.TITLE_KEYWORDS
>): UnmetPlainCondition[] {
  const listFound = (keywords: readonly string[]) =>
    keywords.filter((keyword) => isKeywordInTitle(keyword, facts.title));
  const { include, exclude } = value;
  const missing = include.length > 0 && listFound(include).length === 0;
  const excluded = listFound(exclude);

  const unmet: UnmetPlainCondition[] = [];
  if (missing) {
    const keywords = listAskedNames(include, (name) =>
      exclude.some((keyword) => isKeywordInTitle(keyword, name)),
    );
    unmet.push({ kind: TriggerConditionKinds.TITLE_KEYWORDS, setBy, keywords });
  }
  if (excluded.length > 0) {
    unmet.push({
      kind: ExcludedConditionKinds.EXCLUDED_TITLE_KEYWORDS,
      setBy,
      keywords: excluded,
    });
  }
  return unmet;
}

function listAskedBranches({
  include,
  exclude,
}: NameListSetting): readonly string[] {
  return listAskedNames(include, (branch) => exclude.includes(branch));
}

/** A base GitHub did not name matches no include and cannot be told from an excluded one, so either list holds it. */
function listUnnamedBase(
  lists: NameListSetting,
  setBy: TriggerConditionSetter,
): UnmetPlainCondition[] {
  if (lists.include.length > 0) {
    const branches = listAskedBranches(lists);
    return [{ kind: TriggerConditionKinds.BASE_BRANCHES, setBy, branches }];
  }
  return [
    {
      kind: ExcludedConditionKinds.EXCLUDED_BASE_BRANCH,
      setBy,
      branches: lists.exclude,
    },
  ];
}

/**
 * Git branch names are case-sensitive, so the match is exact. An excluded
 * base leaves one item: that it is also missing from include adds nothing.
 */
function checkBaseBranches({
  value,
  setBy,
  facts,
}: KindCheckInput<
  typeof TriggerConditionKinds.BASE_BRANCHES
>): UnmetPlainCondition[] {
  const { baseRef } = facts;
  const { include, exclude } = value;
  if (baseRef === undefined) {
    return listUnnamedBase(value, setBy);
  }
  if (exclude.includes(baseRef)) {
    return [
      {
        kind: ExcludedConditionKinds.EXCLUDED_BASE_BRANCH,
        setBy,
        base: baseRef,
        branches: exclude,
      },
    ];
  }
  const included = include.length === 0 || include.includes(baseRef);
  if (included) {
    return [];
  }
  return [
    {
      kind: TriggerConditionKinds.BASE_BRANCHES,
      setBy,
      base: baseRef,
      branches: listAskedBranches(value),
    },
  ];
}

/**
 * One scan's steps, glob tokens x path length, the globs a repository
 * writer's and the paths a PR author's: sized for 6000 paths of 200
 * characters, 3000 files each renamed, against a few general globs.
 */
const PATHS_MATCH_STEPS = 40_000_000;

/** The include globs a `paths` condition without any reads: every file. */
const EVERY_PATH: readonly string[] = ["**"];

function listUniqueSorted(globs: readonly string[]): string[] {
  return [...new Set(globs)].toSorted();
}

/**
 * Sorted and deduplicated first, so only an edit to a set of globs checks
 * again. An include list alone digests as a bare list, the form stored stamps
 * already hold.
 */
export function digestPathGlobs(globs: NameListSetting): string {
  const include = listUniqueSorted(globs.include);
  const exclude = listUniqueSorted(globs.exclude);
  const canonical = exclude.length === 0 ? include : { include, exclude };
  const serialized = JSON.stringify(canonical);
  return createHash("sha256").update(serialized).digest("hex");
}

function isPathsStampCurrent(
  globs: NameListSetting,
  facts: ConditionFacts,
): boolean {
  const stamped = facts.stamps.pathsMetDigest;
  return stamped !== undefined && stamped === digestPathGlobs(globs);
}

function matchChangedPaths(
  { include, exclude }: NameListSetting,
  changedPaths: readonly string[],
  facts: ConditionFacts,
): boolean | undefined {
  return matchesAnyGlob(
    include.length === 0 ? EVERY_PATH : include,
    [changedPaths, facts.previousPaths ?? []],
    PATHS_MATCH_STEPS,
    exclude,
  );
}

/** No path was read: `paths` reads as met. */
function isPathsUnseen(facts: ConditionFacts): boolean {
  return facts.changedPaths === undefined;
}

/**
 * Git paths are case-sensitive, so a glob matches as written. A stamp under
 * the same globs meets it before any path is read. A scan past its budget
 * reads as unmet: the head holds, nothing is spent, and a Generate click
 * still runs it. Unread paths read as met: the list is read only when the
 * verdict turns on it (`isVerdictOnPaths`), so a head held on another
 * condition lists no `paths` item, nor an `any` group holding one, until the
 * others pass. GitHub lists at most 3,000 files, so a larger PR matches on
 * those alone. The match is the one `addPathsMatch` scanned.
 */
function checkPaths({
  value,
  setBy,
  facts,
}: KindCheckInput<typeof TriggerConditionKinds.PATHS>): UnmetPlainCondition[] {
  if (isPathsStampCurrent(value, facts) || isPathsUnseen(facts)) {
    return [];
  }
  if (facts.pathsMatched === true) {
    return [];
  }
  const { include, exclude } = value;
  if (exclude.length === 0) {
    return [{ kind: TriggerConditionKinds.PATHS, setBy, paths: include }];
  }
  return [
    {
      kind: ExcludedConditionKinds.EXCLUDED_PATHS,
      setBy,
      paths: exclude,
      include,
    },
  ];
}

/** Each kind's check; a kind without one here is met. */
const KIND_CHECKS: KindChecks = {
  [TriggerConditionKinds.READY_FOR_REVIEW]: checkReadyForReview,
  [TriggerConditionKinds.NEVER]: checkNever,
  [TriggerConditionKinds.SIZE]: checkSize,
  [TriggerConditionKinds.BOTS]: checkBots,
  [TriggerConditionKinds.REVIEW_REQUESTED]: checkReviewRequested,
  [TriggerConditionKinds.CI]: checkCi,
  [TriggerConditionKinds.PATHS]: checkPaths,
  [TriggerConditionKinds.LABELS]: checkLabels,
  [TriggerConditionKinds.TITLE_KEYWORDS]: checkTitleKeywords,
  [TriggerConditionKinds.BASE_BRANCHES]: checkBaseBranches,
};

function runKindCheck<Kind extends TriggerConditionKind>(
  setting: KindSetting<Kind>,
  setBy: TriggerConditionSetter,
  facts: ConditionFacts,
): UnmetPlainCondition[] {
  const check: KindCheck<Kind> | undefined = KIND_CHECKS[setting.kind];
  if (check === undefined) {
    return [];
  }
  return check({ value: setting.value, setBy, facts });
}

function checkCondition(
  condition: EffectiveCondition,
  facts: ConditionFacts,
): UnmetPlainCondition[] {
  return runKindCheck(condition.setting, condition.setBy, facts);
}

function isPathsSetting(
  setting: TriggerConditionSetting,
): setting is PathsSetting {
  return setting.kind === TriggerConditionKinds.PATHS;
}

/** A `paths` condition no stamp meets, so only the changed paths can. */
function isUnstampedPaths(
  condition: EffectiveCondition,
  facts: ConditionFacts,
): boolean {
  const { setting } = condition;
  if (!isPathsSetting(setting)) {
    return false;
  }
  return !isPathsStampCurrent(setting.value, facts);
}

function isConditionMet(
  condition: EffectiveCondition,
  facts: ConditionFacts,
): boolean {
  return checkCondition(condition, facts).length === 0;
}

function isAnyGroupHolding(
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): boolean {
  const { any } = effective;
  const hasPathsMember = any.some((item) => isPathsSetting(item.setting));
  if (any.length === 0 || hasPathsMember) {
    return false;
  }
  return any.every((item) => !isConditionMet(item, facts));
}

/**
 * Whether the changed paths can decide the verdict, judged on the other
 * conditions alone: not while another plain condition holds the head
 * anyway, nor while an `any` group without `paths` holds it, and not for an
 * `any` group another member already meets. `facts` must carry the head's
 * reports, so a `bots` or `ci` member is decided here.
 */
export function isVerdictOnPaths(
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): boolean {
  const isOnPaths = (item: EffectiveCondition) => isUnstampedPaths(item, facts);
  const plain = effective.all.filter((item) => !isOnPaths(item));
  const plainMet = plain.every((item) => isConditionMet(item, facts));
  if (!plainMet) {
    return false;
  }
  if (effective.all.some(isOnPaths)) {
    return !isAnyGroupHolding(effective, facts);
  }
  if (!effective.any.some(isOnPaths)) {
    return false;
  }

  const others = effective.any.filter((item) => !isOnPaths(item));
  return !others.some((item) => isConditionMet(item, facts));
}

function isLabelsSetting(
  setting: TriggerConditionSetting,
): setting is LabelsSetting {
  return setting.kind === TriggerConditionKinds.LABELS;
}

function excludesLabels({ setting }: EffectiveCondition): boolean {
  return isLabelsSetting(setting) && setting.value.exclude.length > 0;
}

/**
 * Whether a label added later could still hold a push whose conditions are
 * met now. Only an exclude list does that: under an include list alone, a new
 * label can only release. In the `any` group another met member keeps the push
 * free, but unread paths prove nothing.
 */
export function canLaterLabelHold(
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): boolean {
  if (effective.all.some(excludesLabels)) {
    return true;
  }
  if (!effective.any.some(excludesLabels)) {
    return false;
  }

  const others = effective.any.filter((item) => !excludesLabels(item));
  return !others.some((item) => {
    const unproven = isPathsUnseen(facts) && isUnstampedPaths(item, facts);
    return !unproven && isConditionMet(item, facts);
  });
}

function isStatusCheckItem(item: UnmetPlainCondition): boolean {
  return (
    item.kind === TriggerConditionKinds.BOTS ||
    item.kind === TriggerConditionKinds.CI
  );
}

/** Whether a check run or status could still release a push, alone or as an `any` member. */
export function awaitsStatusCheck(unmet: readonly UnmetCondition[]): boolean {
  return unmet.some((item) =>
    item.kind === UnmetConditionKinds.ANY
      ? item.conditions.some(isStatusCheckItem)
      : isStatusCheckItem(item),
  );
}

function findPathsSetting(
  effective: EffectiveTriggerConditions,
): PathsSetting | undefined {
  return listSettings(effective).find(isPathsSetting);
}

/**
 * The facts with the `paths` match scanned once for the run, so the verdict
 * and the owed stamp read one answer. Nothing is scanned when no path can
 * decide it: no `paths` condition, unread paths, or a stamp under the
 * current globs. A scan past its budget reads as no match and warns.
 */
export function addPathsMatch(
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
  log?: Logger,
): ConditionFacts {
  const setting = findPathsSetting(effective);
  const { changedPaths } = facts;
  if (setting === undefined || changedPaths === undefined) {
    return facts;
  }
  if (isPathsStampCurrent(setting.value, facts)) {
    return facts;
  }

  const matched = matchChangedPaths(setting.value, changedPaths, facts);
  if (matched === undefined) {
    const previousCount = facts.previousPaths?.length ?? 0;
    log?.warn("generate: paths match budget spent, held as no match", {
      globs: setting.value.include.length + setting.value.exclude.length,
      paths: changedPaths.length + previousCount,
    });
  }
  const pathsMatched = matched === true;
  return { ...facts, pathsMatched };
}

function findMatchedPathsDigest(
  setting: PathsSetting,
  facts: ConditionFacts,
): string | undefined {
  if (facts.pathsMatched !== true) {
    return undefined;
  }
  return digestPathGlobs(setting.value);
}

/** What this run saw that keeps `reviewRequested` or `paths` met for the rest of the PR. */
export function deriveOwedStamps(
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): OwedStamps {
  const reviewRequestedSet = isKindConfigured(
    effective,
    TriggerConditionKinds.REVIEW_REQUESTED,
  );
  const reviewUnstamped = facts.stamps.reviewRequestedMetAt === undefined;
  const owed: Mutable<OwedStamps> = {
    reviewRequested:
      reviewRequestedSet && reviewUnstamped && isReviewRequestSeen(facts),
  };

  const paths = findPathsSetting(effective);
  const pathsDigest =
    paths === undefined ? undefined : findMatchedPathsDigest(paths, facts);
  if (pathsDigest !== undefined) {
    owed.pathsDigest = pathsDigest;
  }
  return owed;
}

/**
 * Every unmet item, in configured order, an unmet `any` group last: every
 * plain condition must pass, and one member of the group is enough.
 */
export function evaluateTriggerConditions(
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): UnmetCondition[] {
  const unmet: UnmetCondition[] = effective.all.flatMap((condition) =>
    checkCondition(condition, facts),
  );
  if (effective.any.length === 0) {
    return unmet;
  }

  const members = effective.any.map((condition) =>
    checkCondition(condition, facts),
  );
  const groupMet = members.some((items) => items.length === 0);
  if (!groupMet) {
    unmet.push({ kind: UnmetConditionKinds.ANY, conditions: members.flat() });
  }
  return unmet;
}

/** One condition's verdict on its own: what it found unmet, empty when met. */
export interface ConditionVerdict {
  readonly kind: TriggerConditionKind;
  /** Whether it sits in the `any` group, where one member met is enough. */
  readonly inAny: boolean;
  readonly unmet: readonly UnmetPlainCondition[];
}

function judgeCondition(
  condition: EffectiveCondition,
  facts: ConditionFacts,
  inAny: boolean,
): ConditionVerdict {
  return {
    kind: condition.setting.kind,
    inAny,
    unmet: checkCondition(condition, facts),
  };
}

/**
 * Every condition judged on its own, in the block's order: the conditions
 * that must all pass, then the `any` group's members. The push's own answer
 * stays `evaluateTriggerConditions`; this is the per-condition view of it.
 */
export function judgeEachCondition(
  effective: EffectiveTriggerConditions,
  facts: ConditionFacts,
): ConditionVerdict[] {
  return [
    ...effective.all.map((condition) =>
      judgeCondition(condition, facts, false),
    ),
    ...effective.any.map((condition) => judgeCondition(condition, facts, true)),
  ];
}
