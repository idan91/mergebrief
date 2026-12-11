import { useId, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import { Skeleton } from "@web/components/Skeleton";
import { TriggerViews, type TriggerView } from "../../../types";
import { ReadBackLines } from "../ReadBackLines";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import { ConditionEditor } from "./ConditionEditor";
import { ConditionNotes } from "./ConditionNotes";
import { Flow } from "./Flow";
import { TryPull } from "./TryPull";
import { ConditionRow } from "./ConditionRow";
import { INSTANCE_CONDITION_KINDS } from "./consts";
import { useTriggerConditionsFacade } from "./useTriggerConditionsFacade";
import styles from "./TriggerConditions.module.scss";

export interface TriggerConditionsProps {
  /** Its sub-tab is the one shown; the block is read only then. */
  shown: boolean;
  /** The view the address names; without one the browser's last choice stands. */
  view?: TriggerView | undefined;
  /** Puts a chosen view in the address. */
  onViewChange?: ((view: TriggerView) => void) | undefined;
  /** The panel's one save, which asks for a sign-in when this one is too old. */
  saver: SettingSaver;
  /** The config file's dotted key still set for the block, which is no longer read. */
  leftover?: string | undefined;
}

/**
 * When the instance briefs a push: the mode, the eight fixed rows with
 * their place in the block, the block read back as lines, and its Save. The
 * rows stay on the page under Every push and Only on Generate, kept but not
 * in force. Focus lands on the chosen mode after a save, Cancel, Keep and
 * Review; a refused save leaves it on Save and says why under it.
 */
export function TriggerConditions({
  shown,
  view,
  onViewChange,
  saver,
  leftover,
}: TriggerConditionsProps) {
  const { t } = useTranslation();
  const saveRef = useRef<HTMLButtonElement>(null);
  const modeRef = useRef<HTMLDivElement>(null);
  const readsAsId = useId();
  const refusalId = useId();
  const form = useTriggerConditionsFacade({
    shown,
    view,
    onViewChange,
    saver,
    saveRef,
    modeRef,
  });
  const { draft } = form;
  const ready = !form.loading && !form.failed;

  // The read-back renders once the block is read; until then it says nothing.
  let describedBy: string | undefined;
  if (ready) {
    describedBy =
      form.problem === undefined ? readsAsId : `${readsAsId} ${refusalId}`;
  }

  return (
    <form
      aria-describedby={describedBy}
      aria-label={t("instance.groups.triggers")}
      className={styles["card"]}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      {leftover === undefined ? null : (
        <p className={styles["leftover"]}>
          <Trans
            components={[
              <code key="line" className={styles["code"]}>
                {leftover}
              </code>,
            ]}
            i18nKey="instance.leftover"
          />
        </p>
      )}
      {form.unreadable ? (
        <p className={styles["unreadable"]} role="status">
          {t("instance.triggerConditions.unreadable")}
        </p>
      ) : null}
      {form.failed ? (
        <div className={styles["failed"]} role="alert">
          <p className={styles["failedText"]}>
            {t("instance.triggerConditions.loadFailed")}
          </p>
          <Button
            disabled={form.retrying}
            loading={form.retrying}
            size={ButtonSizes.SM}
            onClick={form.retry}
          >
            {t("instance.retry")}
          </Button>
        </div>
      ) : null}
      <fieldset className={styles["frame"]} disabled={!ready}>
        <div className={styles["switches"]}>
          <div ref={modeRef}>
            <SegmentedControl
              className={styles["mode"]}
              density={SegmentedDensities.FIELD}
              legend={t("instance.triggerConditions.mode.legend")}
              name="trigger-mode"
              options={form.modeOptions}
              showLegend
              value={draft.mode}
              onChange={form.choose}
            />
          </div>
          <SegmentedControl
            className={styles["mode"]}
            density={SegmentedDensities.FIELD}
            legend={t("instance.triggerConditions.view.legend")}
            name="trigger-view"
            options={form.viewOptions}
            showLegend
            value={form.view}
            onChange={form.chooseView}
          />
        </div>
        {form.modeNote === undefined ? null : (
          <p className={styles["modeNote"]}>
            {form.modeNote} {t("instance.triggerConditions.mode.rowsKept")}
          </p>
        )}
        {ready && form.view === TriggerViews.FLOW ? (
          <Flow
            mode={draft.mode}
            oneOfFault={form.faults?.anyGroup === true}
            outcome={form.trial.outcome}
            placementOptions={form.placementOptions}
            rows={form.rows}
            values={draft.values}
            onEdit={form.editValue}
            onPlace={form.place}
          />
        ) : null}
        {ready && form.view === TriggerViews.LIST ? (
          <ul className={styles["rows"]}>
            {form.rows.map((row) => (
              <ConditionRow
                key={row.kind}
                editor={
                  row.takesValue ? (
                    <ConditionEditor
                      kind={row.kind}
                      values={draft.values}
                      onEdit={form.editValue}
                    />
                  ) : undefined
                }
                placementOptions={form.placementOptions}
                row={row}
                onPlace={form.place}
              />
            ))}
          </ul>
        ) : null}
        {ready ? null : (
          <Skeleton
            className={styles["rows"]}
            label={t("instance.triggerConditions.loading")}
          >
            {INSTANCE_CONDITION_KINDS.map((kind) => (
              <div key={kind} className={styles["shape"]}>
                <Skeleton.Rectangle width="38%" />
                <Skeleton.Rectangle width="64%" />
              </div>
            ))}
          </Skeleton>
        )}
        {form.faults?.empty === true ? (
          <p className={styles["fault"]}>
            {t("instance.triggerConditions.fault.empty")}
          </p>
        ) : null}
        {form.faults?.anyGroup === true ? (
          <p className={styles["fault"]}>
            {t("instance.triggerConditions.fault.anyGroup")}
          </p>
        ) : null}
        {ready ? (
          <section className={styles["readsAs"]} id={readsAsId}>
            <h3 className={styles["readsAsLabel"]}>
              {t("instance.triggerConditions.readBack.readsAs")}
            </h3>
            <ReadBackLines readBack={form.readBack} />
          </section>
        ) : null}
        {ready ? (
          <TryPull
            blocked={form.trial.blocked}
            pressedKey={form.trial.pressedKey}
            pulls={form.trial.pulls}
            pullsFailed={form.trial.pullsFailed}
            pullsLoading={form.trial.pullsLoading}
            pullsRetrying={form.trial.pullsRetrying}
            report={form.trial.report}
            onPress={form.trial.press}
            onRetryPulls={form.trial.retryPulls}
          />
        ) : null}
        <ConditionNotes />
      </fieldset>
      <SaveOutcome
        busy={form.busy}
        dirty={form.dirty}
        footer
        problem={form.problem}
        problemId={refusalId}
        savable={form.savable}
        saved={form.saved}
        saveRef={saveRef}
        sending={form.sending}
        stale={form.stale}
        onCancel={form.cancel}
        onKeep={form.keepTheirs}
        onReview={form.reviewOwn}
      />
    </form>
  );
}
