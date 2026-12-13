import { ConfigRowLayouts, type ConfigRowLayout } from "../ConfigRow/types";
import { InstanceEditors, type InstanceGroup } from "../types";

/** The attachment limits read as figures side by side; every other group's keys read as lines. */
export function resolveRowsLayout(group: InstanceGroup): ConfigRowLayout {
  return group.editor === InstanceEditors.ATTACHMENTS
    ? ConfigRowLayouts.FIGURE
    : ConfigRowLayouts.LINE;
}
