import type { TriggerConditionsTryOutcome } from "contract";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { SegmentedOption } from "@web/components/SegmentedControl";
import type { UnknownValue } from "@web/utils/open-enum/types";
import {
  TriggerModes,
  type ConditionPlacement,
  type ConditionRowView,
  type ConditionValues,
  type InstanceConditionKind,
  type TriggerMode,
} from "../types";
import { AddCondition } from "./AddCondition";
import { FlowNode } from "./FlowNode";
import { useFlowFacade } from "./useFlowFacade";
import styles from "./Flow.module.scss";

export interface FlowProps {
  rows: readonly ConditionRowView[];
  mode: TriggerMode;
  values: ConditionValues;
  placementOptions: readonly SegmentedOption<ConditionPlacement>[];
  /** What a push to the pull request tried would get, while that try matches the draft. */
  outcome: TriggerConditionsTryOutcome | UnknownValue | undefined;
  /** The save would refuse the One of group as it stands. */
  oneOfFault: boolean;
  onPlace: (kind: InstanceConditionKind, placement: ConditionPlacement) => void;
  onEdit: (values: Partial<ConditionValues>) => void;
}

/**
 * The draft as the path a push takes, left to right: the start, each
 * Required condition, the One of fork, the end. On a phone it runs down the
 * page. The joining lines are drawn in CSS, so assistive tech reads the steps
 * alone. Under Every push and Only on Generate the path skips the conditions,
 * which stay beside it until a save removes them.
 */
export function Flow({
  rows,
  mode,
  values,
  placementOptions,
  outcome,
  oneOfFault,
  onPlace,
  onEdit,
}: FlowProps) {
  const { t } = useTranslation();
  const forkId = useId();
  const keptId = useId();
  const flow = useFlowFacade({
    rows,
    mode,
    placementOptions,
    outcome,
    onPlace,
  });
  const { layout } = flow;
  const addShown =
    mode === TriggerModes.CONDITIONS && layout.unplaced.length > 0;

  return (
    <div className={styles["panel"]} ref={flow.panelRef} tabIndex={-1}>
      <ol
        aria-label={t("instance.triggerConditions.flow.label")}
        className={styles["path"]}
      >
        <li className={styles["step"]}>
          <span className={styles["terminal"]}>
            {t("instance.triggerConditions.flow.start")}
          </span>
        </li>
        {mode === TriggerModes.ONLY_ON_GENERATE ? (
          <li className={styles["step"]}>
            <span className={styles["generate"]}>
              {t("instance.triggerConditions.flow.generate")}
            </span>
          </li>
        ) : null}
        {layout.required.map((row) => (
          <li key={row.kind} className={styles["step"]}>
            <FlowNode
              nodeRef={flow.registerNode(row.kind)}
              placementOptions={flow.pathPlacements}
              row={row}
              sheet={flow.sheet}
              values={values}
              onEdit={onEdit}
              onMove={flow.move}
              onRemove={flow.remove}
            />
          </li>
        ))}
        {addShown ? (
          <li className={styles["step"]}>
            <AddCondition
              label={t("instance.triggerConditions.flow.addRequired")}
              sheet={flow.sheet}
              triggerRef={flow.addRef}
              unplaced={layout.unplaced}
              onAdd={flow.addRequired}
            />
          </li>
        ) : null}
        {layout.oneOf.length === 0 ? null : (
          <li className={styles["step"]}>
            <div
              aria-labelledby={forkId}
              className={styles["fork"]}
              data-fault={oneOfFault ? "" : undefined}
              role="group"
            >
              <p className={styles["forkLabel"]} id={forkId}>
                {t("instance.triggerConditions.flow.oneOf")}
              </p>
              <ul className={styles["branches"]}>
                {layout.oneOf.map((row) => (
                  <li key={row.kind} className={styles["branch"]}>
                    <FlowNode
                      nodeRef={flow.registerNode(row.kind)}
                      placementOptions={flow.pathPlacements}
                      row={row}
                      sheet={flow.sheet}
                      values={values}
                      onEdit={onEdit}
                      onMove={flow.move}
                      onRemove={flow.remove}
                    />
                  </li>
                ))}
              </ul>
              <div className={styles["forkFoot"]}>
                {addShown ? (
                  <AddCondition
                    label={t("instance.triggerConditions.flow.addOneOf")}
                    sheet={flow.sheet}
                    unplaced={layout.unplaced}
                    onAdd={flow.addOneOf}
                  />
                ) : null}
              </div>
            </div>
          </li>
        )}
        <li className={styles["step"]}>
          <span className={styles["terminal"]} data-end={flow.end}>
            {flow.endLabel}
          </span>
        </li>
      </ol>
      {layout.kept.length === 0 ? null : (
        <section aria-labelledby={keptId} className={styles["kept"]}>
          <h3 className={styles["keptLabel"]} id={keptId}>
            {t("instance.triggerConditions.flow.kept")}
          </h3>
          <ul className={styles["keptNodes"]}>
            {layout.kept.map((row) => (
              <li key={row.kind}>
                <FlowNode
                  nodeRef={flow.registerNode(row.kind)}
                  placementOptions={flow.pathPlacements}
                  row={row}
                  sheet={flow.sheet}
                  values={values}
                  onEdit={onEdit}
                  onMove={flow.move}
                  onRemove={flow.remove}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
