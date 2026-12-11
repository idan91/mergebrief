import { useTranslation } from "react-i18next";

import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import type { ListNotice } from "../../allowed-lists/types";
import { ConnectionField } from "../../ConnectionList/ConnectionForm/ConnectionField";
import { ConnectionFieldInputs } from "../../ConnectionList/ConnectionForm/ConnectionField/types";
import { SaveOutcome } from "../../SaveOutcome";
import {
  useTrackerFormFacade,
  type TrackerFormOptions,
} from "./useTrackerFormFacade";
import styles from "./TrackerForm.module.scss";

export interface TrackerFormProps extends TrackerFormOptions {
  /** The form's accessible name: what it adds or changes. */
  label: string;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** This form's write is on the wire. */
  sending: boolean;
  /** Why the last save was refused. */
  problem: ListNotice | undefined;
}

/**
 * One tracker's form: the kind for a new one, the kind's fields, Cancel,
 * which closes it, and Save, which stays in view and off until the fields
 * differ and keep the config file's rules. Enter in a field saves.
 */
export function TrackerForm({
  label,
  busy,
  sending,
  problem,
  ...options
}: TrackerFormProps) {
  const { t } = useTranslation();
  const form = useTrackerFormFacade(options);

  return (
    <form
      aria-label={label}
      className={styles["form"]}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      {form.choosesKind ? (
        <SegmentedControl
          density={SegmentedDensities.FIELD}
          legend={t("instance.trackers.kindLegend")}
          name="tracker-kind"
          options={form.kindOptions}
          showLegend
          value={form.kind}
          onChange={form.chooseKind}
        />
      ) : undefined}
      {form.fields.map((field) => (
        <ConnectionField
          key={field.field}
          hint={field.hint}
          inputRef={field.inputRef}
          label={field.label}
          problem={field.problem}
          type={ConnectionFieldInputs.TEXT}
          value={field.value}
          onChange={(text) => {
            form.editField(field.field, text);
          }}
        />
      ))}
      <SaveOutcome
        busy={busy}
        dirty={form.dirty}
        holdsCancel
        holdsSave
        problem={problem}
        savable={form.savable}
        saved={false}
        saveRef={form.saveRef}
        sending={sending}
        stale={undefined}
        onCancel={form.cancel}
        onKeep={form.cancel}
        onReview={form.cancel}
      />
    </form>
  );
}
