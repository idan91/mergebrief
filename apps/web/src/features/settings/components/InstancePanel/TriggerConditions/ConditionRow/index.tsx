import clsx from "clsx";
import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { Popover } from "@web/components/Popover";
import { PopoverFocusTargets } from "@web/components/Popover/types";
import {
  SegmentedControl,
  SegmentedDensities,
  type SegmentedOption,
} from "@web/components/SegmentedControl";
import { useMobileViewport } from "@web/hooks/useMobileViewport";
import type {
  ConditionPlacement,
  ConditionRowView,
  InstanceConditionKind,
} from "../types";
import styles from "./ConditionRow.module.scss";

export interface ConditionRowProps {
  row: ConditionRowView;
  placementOptions: readonly SegmentedOption<ConditionPlacement>[];
  /** The row's value editor, opened from its Edit button; absent on a row that takes no value. */
  editor: ReactNode;
  onPlace: (kind: InstanceConditionKind, placement: ConditionPlacement) => void;
}

/**
 * One condition: its name, one line under it, an Edit button on a row that
 * takes a value, and where it sits in the block. A One of row carries a bar
 * on its leading edge, so the group reads as one down the list. A fault the
 * server would refuse takes the line's place, so every row keeps one height.
 * With a pull request tried, the row carries its mark: a check where the
 * condition is met, the waiting mark and what held it in the line's place
 * where it is not.
 */
export function ConditionRow({
  row,
  placementOptions,
  editor,
  onPlace,
}: ConditionRowProps) {
  const { t } = useTranslation();
  const mobile = useMobileViewport();
  const faultId = useId();
  const line = row.mark?.line ?? row.line;

  return (
    <li
      aria-describedby={row.fault === undefined ? undefined : faultId}
      className={styles["row"]}
      data-placement={row.placement}
    >
      <div className={styles["text"]}>
        <span className={styles["name"]}>
          {row.mark === undefined ? null : (
            <span
              className={styles["mark"]}
              data-state={row.mark.met ? "met" : "held"}
            >
              <Icon
                name={
                  row.mark.met ? IconNames.CHECK : IconNames.HOURGLASS_MEDIUM
                }
                size={IconSizes.SM}
              />
              <span className="sr-only">{row.mark.label}</span>
            </span>
          )}
          {row.name}
        </span>
        {row.fault === undefined ? (
          <span className={styles["line"]} title={line}>
            {line}
          </span>
        ) : (
          <span
            className={clsx(styles["line"], styles["fault"])}
            id={faultId}
            title={row.fault}
          >
            {row.fault}
          </span>
        )}
      </div>
      <div className={styles["controls"]}>
        {editor === undefined ? null : (
          <Popover
            focusOnOpen={PopoverFocusTargets.CONTENT}
            placement="bottom-end"
          >
            <Popover.Trigger>
              <Button
                aria-label={t("instance.triggerConditions.editLabel", {
                  name: row.name,
                })}
                className={styles["edit"]}
                size={ButtonSizes.SM}
              >
                {t("instance.triggerConditions.edit")}
              </Button>
            </Popover.Trigger>
            <Popover.Content
              className={styles["editor"]}
              label={row.name}
              sheet={mobile}
            >
              {editor}
            </Popover.Content>
          </Popover>
        )}
        <SegmentedControl
          className={styles["placement"]}
          density={SegmentedDensities.FIELD}
          legend={row.name}
          name={`placement-${row.kind}`}
          options={placementOptions}
          value={row.placement}
          onChange={(placement) => {
            onPlace(row.kind, placement);
          }}
        />
      </div>
    </li>
  );
}
