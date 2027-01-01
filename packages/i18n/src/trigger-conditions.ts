import type { TFunction } from "i18next";
import {
  BotStates,
  type ExcludedConditionKind,
  ExcludedConditionKinds,
  ReviewBots,
  SizeBoundSides,
  type TriggerConditionKind,
  TriggerConditionKinds,
  type TriggerConditionSetter,
  type UnmetBaseBranches,
  UnmetConditionKinds,
  type ReviewBot,
  type UnmetBot,
  type UnmetCi,
  type UnmetExcludedBaseBranch,
  type UnmetExcludedPaths,
  type UnmetPlainCondition,
  type UnmetSize,
} from "types/trigger-conditions";

/** Each review bot's product name, a proper noun shown as is. */
export const ReviewBotNames = {
  [ReviewBots.UNBLOCKED]: "Unblocked",
  [ReviewBots.CODERABBIT]: "CodeRabbit",
  [ReviewBots.CLAUDE]: "Claude Code Review",
  [ReviewBots.GREPTILE]: "Greptile",
  [ReviewBots.COPILOT]: "Copilot",
} as const satisfies Record<ReviewBot, string>;

/** An unmet condition as a reader holds it: no reason names a bot's verdict, so a reader may keep one it predates. */
export type DescribableCondition =
  | Exclude<UnmetPlainCondition, UnmetBot>
  | Omit<UnmetBot, "verdict">;

/** How a surface writes third-party text (a label, a branch, a glob, a check) into a reason. */
export interface UnmetConditionFormat {
  readonly t: TFunction;
  readonly formatName: (name: string) => string;
  readonly formatNames: (names: readonly string[]) => string;
  readonly formatChecks: (names: readonly string[]) => string;
}

function describeSize(t: TFunction, condition: UnmetSize): string {
  const params = {
    actual: String(condition.actual),
    measure: t(`triggerCondition.reason.sizeMeasure.${condition.measure}`),
    limit: String(condition.limit),
  };
  if (condition.side === SizeBoundSides.MAX) {
    return t("triggerCondition.reason.sizeMax", params);
  }
  return t("triggerCondition.reason.sizeMin", params);
}

function describeBaseBranches(
  format: UnmetConditionFormat,
  condition: UnmetBaseBranches,
): string {
  const { t, formatName, formatNames } = format;
  const branches = formatNames(condition.branches);
  const count = condition.branches.length;
  if (condition.base === undefined) {
    return t("triggerCondition.reason.baseUnnamed", { branches, count });
  }
  const base = formatName(condition.base);
  return t("triggerCondition.reason.base-branches", { base, branches, count });
}

function describeExcludedBase(
  format: UnmetConditionFormat,
  condition: UnmetExcludedBaseBranch,
): string {
  const { t, formatName, formatNames } = format;
  if (condition.base === undefined) {
    return t("triggerCondition.reason.excludedBaseUnnamed", {
      branches: formatNames(condition.branches),
      count: condition.branches.length,
    });
  }
  const base = formatName(condition.base);
  return t("triggerCondition.reason.excluded-base-branch", { base });
}

function describeExcludedPaths(
  { t, formatNames }: UnmetConditionFormat,
  condition: UnmetExcludedPaths,
): string {
  const paths = formatNames(condition.paths);
  const count = condition.include.length;
  if (count === 0) {
    return t("triggerCondition.reason.excluded-paths", { paths });
  }
  const include = formatNames(condition.include);
  return t("triggerCondition.reason.excludedPathsWithInclude", {
    include,
    paths,
    count,
  });
}

function describeBot(
  t: TFunction,
  condition: Omit<UnmetBot, "verdict">,
): string {
  const bot = ReviewBotNames[condition.bot];
  if (condition.state === BotStates.ISSUES) {
    return t("triggerCondition.reason.bots.issues", {
      bot,
      count: condition.issues ?? 0,
    });
  }
  return t(`triggerCondition.reason.bots.${condition.state}`, { bot });
}

/** A refused read decides every missing name, so the permission line stands in for them. */
function describeCi(
  format: UnmetConditionFormat,
  condition: UnmetCi,
): string[] {
  const { t, formatChecks } = format;
  const reasons: string[] = [];
  if (condition.failed.length > 0) {
    const checks = formatChecks(condition.failed);
    reasons.push(t("triggerCondition.reason.ciFailed", { checks }));
  }
  if (condition.running.length > 0) {
    const checks = formatChecks(condition.running);
    reasons.push(t("triggerCondition.reason.ciRunning", { checks }));
  }
  if (condition.permissionMissing) {
    reasons.push(t("triggerCondition.reason.ciPermissionMissing"));
  } else if (condition.missing.length > 0) {
    const checks = formatChecks(condition.missing);
    const count = condition.missing.length;
    reasons.push(t("triggerCondition.reason.ciMissing", { checks, count }));
  }
  return reasons;
}

/** One unmet condition's reasons in the catalog's words: one per kind, CI one per state with checks in it. */
export function describeUnmetCondition(
  condition: DescribableCondition,
  format: UnmetConditionFormat,
): string[] {
  const { t, formatNames } = format;
  switch (condition.kind) {
    case TriggerConditionKinds.READY_FOR_REVIEW:
    case TriggerConditionKinds.NEVER:
    case TriggerConditionKinds.REVIEW_REQUESTED:
      return [t(`triggerCondition.reason.${condition.kind}`)];
    case TriggerConditionKinds.SIZE:
      return [describeSize(t, condition)];
    case TriggerConditionKinds.LABELS:
      return [
        t("triggerCondition.reason.labels", {
          labels: formatNames(condition.labels),
          count: condition.labels.length,
        }),
      ];
    case TriggerConditionKinds.TITLE_KEYWORDS:
      return [
        t("triggerCondition.reason.title-keywords", {
          keywords: formatNames(condition.keywords),
          count: condition.keywords.length,
        }),
      ];
    case TriggerConditionKinds.BASE_BRANCHES:
      return [describeBaseBranches(format, condition)];
    case TriggerConditionKinds.PATHS:
      return [
        t("triggerCondition.reason.paths", {
          paths: formatNames(condition.paths),
          count: condition.paths.length,
        }),
      ];
    case ExcludedConditionKinds.EXCLUDED_LABELS:
      return [
        t("triggerCondition.reason.excluded-labels", {
          labels: formatNames(condition.labels),
          count: condition.labels.length,
        }),
      ];
    case ExcludedConditionKinds.EXCLUDED_TITLE_KEYWORDS:
      return [
        t("triggerCondition.reason.excluded-title-keywords", {
          keywords: formatNames(condition.keywords),
          count: condition.keywords.length,
        }),
      ];
    case ExcludedConditionKinds.EXCLUDED_BASE_BRANCH:
      return [describeExcludedBase(format, condition)];
    case ExcludedConditionKinds.EXCLUDED_PATHS:
      return [describeExcludedPaths(format, condition)];
    case TriggerConditionKinds.BOTS:
      return [describeBot(t, condition)];
    case TriggerConditionKinds.CI:
      return describeCi(format, condition);
  }
}

const CONDITION_BY_EXCLUDED_KIND = {
  [ExcludedConditionKinds.EXCLUDED_LABELS]: TriggerConditionKinds.LABELS,
  [ExcludedConditionKinds.EXCLUDED_TITLE_KEYWORDS]:
    TriggerConditionKinds.TITLE_KEYWORDS,
  [ExcludedConditionKinds.EXCLUDED_BASE_BRANCH]:
    TriggerConditionKinds.BASE_BRANCHES,
  [ExcludedConditionKinds.EXCLUDED_PATHS]: TriggerConditionKinds.PATHS,
} as const satisfies Record<ExcludedConditionKind, TriggerConditionKind>;

/** Whether an unmet item says a name on an exclude list held the push. */
export function isExcludedKind(kind: string): kind is ExcludedConditionKind {
  return Object.hasOwn(CONDITION_BY_EXCLUDED_KIND, kind);
}

interface OwnedItem {
  readonly kind: TriggerConditionKind | ExcludedConditionKind;
  readonly setBy: TriggerConditionSetter;
}

/** One configured condition of an `any` group: every item it left unmet, all of which must clear. */
export interface AnyGroupMember<Item> {
  readonly setBy: TriggerConditionSetter;
  readonly items: readonly Item[];
}

function findConfiguredKind(kind: OwnedItem["kind"]): TriggerConditionKind {
  return isExcludedKind(kind) ? CONDITION_BY_EXCLUDED_KIND[kind] : kind;
}

/**
 * An `any` group's flat items by the condition that left them. A block sets
 * each kind once, so items of one kind, or of its exclude list, share one.
 */
export function groupByConfiguredCondition<Item extends OwnedItem>(
  items: readonly Item[],
): AnyGroupMember<Item>[] {
  const members = new Map<TriggerConditionKind, AnyGroupMember<Item>>();
  for (const item of items) {
    const condition = findConfiguredKind(item.kind);
    const earlier = members.get(condition)?.items ?? [];
    members.set(condition, { setBy: item.setBy, items: [...earlier, item] });
  }
  return [...members.values()];
}

/** An `any` group's member on one line, its reasons as sentences, then whose setting it is; none when its items give no reason. */
export function describeAnyGroupMember(
  { setBy, items }: AnyGroupMember<DescribableCondition>,
  format: UnmetConditionFormat,
): string[] {
  const { t } = format;
  const [first, ...others] = items.flatMap((item) =>
    describeUnmetCondition(item, format),
  );
  if (first === undefined) {
    return [];
  }

  const reason = others.reduce(
    (joined, next) =>
      t("triggerCondition.joinedReasons", { first: joined, second: next }),
    first,
  );
  const owner = t(`triggerCondition.setBy.${setBy}`);
  return [t("triggerCondition.condition", { reason, setBy: owner })];
}

type KindDecidedCondition = Exclude<
  UnmetPlainCondition,
  UnmetBot | UnmetCi
>["kind"];

interface WaitDecidingByKind {
  readonly kind: KindDecidedCondition;
}

/** The fields deciding a wait, so a reader that widens a field it never reads still passes its items. */
type WaitDecidingItem =
  | WaitDecidingByKind
  | Pick<UnmetBot, "kind" | "state">
  | Pick<UnmetCi, "kind" | "permissionMissing" | "failed">;

interface WaitDecidingAnyGroup {
  readonly kind: typeof UnmetConditionKinds.ANY;
  readonly conditions: readonly WaitDecidingItem[];
}

type WaitDecidingCondition = WaitDecidingItem | WaitDecidingAnyGroup;

/** Whether some configured condition of an `any` group clears by itself, which takes all its items. */
function holdsWaitingMember(items: readonly WaitDecidingItem[]): boolean {
  const blockedKinds = new Set(
    items
      .filter((item) => !isWaitingCondition(item))
      .map((item) => findConfiguredKind(item.kind)),
  );
  return items.some((item) => !blockedKinds.has(findConfiguredKind(item.kind)));
}

/**
 * A condition that clears by itself, a bot or CI still working, as against
 * one someone has to act on. Decided by the state, never the kind.
 */
export function isWaitingCondition(condition: WaitDecidingCondition): boolean {
  switch (condition.kind) {
    case TriggerConditionKinds.BOTS:
      return (
        condition.state === BotStates.NOT_STARTED ||
        condition.state === BotStates.RUNNING
      );
    case TriggerConditionKinds.CI:
      return !condition.permissionMissing && condition.failed.length === 0;
    case UnmetConditionKinds.ANY:
      return holdsWaitingMember(condition.conditions);
    default:
      return false;
  }
}

/** Waits first, then the conditions someone must act on, the `any` group last. */
export function sortUnmetConditions<Condition extends WaitDecidingCondition>(
  unmet: readonly Condition[],
): Condition[] {
  const plain = unmet.filter((item) => item.kind !== UnmetConditionKinds.ANY);
  const groups = unmet.filter((item) => item.kind === UnmetConditionKinds.ANY);
  const waits = plain.filter(isWaitingCondition);
  const blockers = plain.filter((item) => !isWaitingCondition(item));
  return [...waits, ...blockers, ...groups];
}
