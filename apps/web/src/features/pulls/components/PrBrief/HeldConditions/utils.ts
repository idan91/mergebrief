import { UnmetConditionKinds } from "types/trigger-conditions";

import type { HeldCondition } from "@web/utils/unmet-conditions/types";
import type { ConditionRow } from "./types";

/** One unmet item as the row that shows it: an `any` group, or a condition of its own. */
export function shapeConditionRow(condition: HeldCondition): ConditionRow {
  // No two unmet items share their content, so it is a stable React key.
  const key = JSON.stringify(condition);
  if (condition.kind === UnmetConditionKinds.ANY) {
    return { key, group: condition, member: undefined };
  }
  const member = { setBy: condition.setBy, items: [condition] };
  return { key, group: undefined, member };
}
