import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import {
  IconButton,
  IconButtonSizes,
  IconButtonVariants,
} from "@web/components/IconButton";
import { Popover } from "@web/components/Popover";
import { PopoverFocusTargets } from "@web/components/Popover/types";
import { RowButton } from "@web/components/RowButton";
import {
  SegmentedControl,
  SegmentedDensities,
  type SegmentedOption,
} from "@web/components/SegmentedControl";
import { ConditionEditor } from "../../ConditionEditor";
import { ConditionMark } from "../../ConditionMark";
import type {
  ConditionPlacement,
  ConditionRowView,
  ConditionValues,
  InstanceConditionKind,
} from "../../types";
import { readNodeState } from "../utils";
import styles from "./FlowNode.module.scss";

export interface FlowNodeProps {
  row: ConditionRowView;
  /** The draft's values, for the editor the list's Edit opens. */
  values: ConditionValues;
  /** Required and One of, the two places on the path. */
  placementOptions: readonly SegmentedOption<ConditionPlacement>[];
  /** Rises as a sheet on a phone. */
  sheet: boolean;
  nodeRef: Ref<HTMLButtonElement>;
  onEdit: (values: Partial<ConditionValues>) => void;
  onMove: (kind: InstanceConditionKind, placement: ConditionPlacement) => void;
  onRemove: (kind: InstanceConditionKind) => void;
}

/**
 * One condition on the path: its name and one line, which a fault the save
 * would refuse or what held it on the pull request tried replaces. The node
 * opens the condition's editor with its place on the path; the control in its
 * corner sets the condition to Off.
 */
export function FlowNode({
  row,
  values,
  placementOptions,
  sheet,
  nodeRef,
  onEdit,
  onMove,
  onRemove,
}: FlowNodeProps) {
  const { t } = useTranslation();
  const line = row.fault ?? row.mark?.line ?? row.line;
  const removeLabel = t("instance.triggerConditions.flow.remove", {
    name: row.name,
  });

  return (
    <div className={styles["node"]} data-state={readNodeState(row)}>
      <Popover
        focusOnOpen={PopoverFocusTargets.CONTENT}
        placement="bottom-start"
      >
        <Popover.Trigger>
          <RowButton className={styles["open"]} ref={nodeRef}>
            <span className={styles["name"]}>
              <span className={styles["nameText"]}>{row.name}</span>
              {row.mark === undefined ? null : (
                <ConditionMark mark={row.mark} />
              )}
            </span>
            <span className={styles["line"]} title={line}>
              {line}
            </span>
          </RowButton>
        </Popover.Trigger>
        <Popover.Content
          className={styles["editor"]}
          label={row.name}
          sheet={sheet}
        >
          {row.takesValue ? (
            <ConditionEditor kind={row.kind} values={values} onEdit={onEdit} />
          ) : null}
          <SegmentedControl
            className={styles["placement"]}
            density={SegmentedDensities.FIELD}
            legend={t("instance.triggerConditions.flow.placement", {
              name: row.name,
            })}
            name={`flow-placement-${row.kind}`}
            options={placementOptions}
            showLegend
            value={row.placement}
            onChange={(placement) => {
              onMove(row.kind, placement);
            }}
          />
        </Popover.Content>
      </Popover>
      <IconButton
        callout="top"
        className={styles["remove"]}
        label={removeLabel}
        size={IconButtonSizes.SM}
        variant={IconButtonVariants.OUTLINE}
        onClick={() => {
          onRemove(row.kind);
        }}
      >
        <Icon name={IconNames.X} size={IconSizes.SM} />
      </IconButton>
    </div>
  );
}
