// What the audit row keeps of a trigger conditions save: how many
// conditions the block sets, never a value an Operator typed. The ledger
// takes a kebab-case token or a number, so the names cannot ride along.
import type {
  StoredTriggerConditionsReading,
  TriggerConditionsBlock,
} from "generators/trigger-conditions";
import type { AuditSettingValue } from "../../../product-operations/audit";

/** How the audit row writes an instance with no conditions stored. */
const NONE_TOKEN = "none";
const OFF_TOKEN = "off";
const UNREADABLE_TOKEN = "unreadable";

/** The block as the audit row writes it: `none`, `off`, or how many conditions it sets, inside `any` included. */
export function summarizeTriggerConditions(
  block: TriggerConditionsBlock | undefined,
): AuditSettingValue {
  if (block === undefined) {
    return NONE_TOKEN;
  }
  if (block.off) {
    return OFF_TOKEN;
  }
  return block.all.length + block.any.length;
}

/** The stored block before a save: `unreadable` when it no longer parses, else as `summarizeTriggerConditions` writes it. */
export function summarizeStoredTriggerConditions(
  stored: StoredTriggerConditionsReading,
): AuditSettingValue {
  if (stored.unreadable) {
    return UNREADABLE_TOKEN;
  }
  return summarizeTriggerConditions(stored.block);
}
