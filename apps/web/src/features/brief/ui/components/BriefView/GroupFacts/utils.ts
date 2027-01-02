import type { TFunction } from "i18next";

import {
  hasChangedLines,
  isAttributedGroupView,
  type GroupView,
} from "../../../../model/utils/view-model";

export function resolveGroupSummary(t: TFunction, group: GroupView): string {
  if (isAttributedGroupView(group)) {
    return group.group.summary;
  }
  if (hasChangedLines(group)) {
    return t("brief.unattributed.remainderSummary");
  }
  return t("brief.unattributed.flagsOnlySummary");
}

export function hasLineTotal(group: GroupView): boolean {
  return isAttributedGroupView(group) || hasChangedLines(group);
}
