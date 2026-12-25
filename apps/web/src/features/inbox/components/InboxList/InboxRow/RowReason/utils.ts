import { groupByConfiguredCondition, isExcludedKind } from "i18n";
import type { TFunction } from "i18next";
import { GenerationStatuses, UnmetConditionKinds } from "types";

import { isNoLongerOpen } from "@web/features/pulls/utils";
import {
  describeUnmetReasons,
  splitUnmetConditions,
} from "@web/utils/unmet-conditions";
import type {
  HeldCondition,
  HeldPlainCondition,
} from "@web/utils/unmet-conditions/types";
import type { InboxGeneration, InboxItem } from "../../../../types";
import type { HeldReason } from "./types";

/** An `any` group of one configured condition is that condition, so its items stand on their own. */
function unwrapLoneMember(condition: HeldCondition): readonly HeldCondition[] {
  if (condition.kind !== UnmetConditionKinds.ANY) {
    return [condition];
  }
  const members = groupByConfiguredCondition(condition.conditions);
  return members.length === 1 ? condition.conditions : [condition];
}

function findExclusion(
  condition: HeldCondition,
): HeldPlainCondition | undefined {
  const items =
    condition.kind === UnmetConditionKinds.ANY
      ? condition.conditions
      : [condition];
  return items.find((item) => isExcludedKind(item.kind));
}

/** One line for an unmet item: an `any` group by its size, after what excluded the push if one of its members did. */
function describeLead(
  t: TFunction,
  condition: HeldCondition,
): string | undefined {
  if (condition.kind !== UnmetConditionKinds.ANY) {
    return describeUnmetReasons(t, condition)[0];
  }
  const count = groupByConfiguredCondition(condition.conditions).length;
  const exclusion = findExclusion(condition);
  if (exclusion === undefined) {
    return t("home.inbox.held.anyGroup", { count });
  }
  const [reason] = describeUnmetReasons(t, exclusion);
  if (reason === undefined) {
    return undefined;
  }
  return t("home.inbox.held.anyGroupExcluded", { reason, count });
}

/**
 * What the row's second line says about an open pull request's held head:
 * the first item someone must act on, else the first wait, and how many
 * more there are. One that says what excluded the push leads its side.
 * Nothing for any other head, nor for a list this bundle read only in part,
 * whose lead or count may be wrong.
 */
export function readHeldReason(
  t: TFunction,
  generation: InboxGeneration | undefined,
  state: InboxItem["state"],
): HeldReason | undefined {
  const held = generation?.status === GenerationStatuses.HELD;
  if (!held || isNoLongerOpen(state)) {
    return undefined;
  }
  if (generation.unmetConditionsPartial === true) {
    return undefined;
  }

  const unmet = (generation.unmetConditions ?? []).flatMap(unwrapLoneMember);
  const { needs, waits } = splitUnmetConditions(unmet);
  const candidates = needs.length > 0 ? needs : waits;
  const excluding = candidates.find(
    (condition) => findExclusion(condition) !== undefined,
  );
  const lead = excluding ?? candidates[0];
  if (lead === undefined) {
    return undefined;
  }
  const text = describeLead(t, lead);
  if (text === undefined) {
    return undefined;
  }
  return { text, more: unmet.length - 1 };
}
