import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { IconName } from "@web/components/Icon/types";
import { SegmentedControl } from "@web/components/SegmentedControl";
import type { ListNotice } from "../../allowed-lists/types";
import { ConnectionField } from "../../ConnectionList/ConnectionForm/ConnectionField";
import { ConnectionFieldInputs } from "../../ConnectionList/ConnectionForm/ConnectionField/types";
import { ProviderMark } from "../../ProviderMark";
import { SaveOutcome } from "../../SaveOutcome";
import {
  useTrackerFormFacade,
  type TrackerFormOptions,
} from "./useTrackerFormFacade";
import styles from "./TrackerForm.module.scss";

export interface TrackerFormProps extends TrackerFormOptions {
  /** The form's name: what it adds or changes. A new tracker's form shows it as its title. */
  label: string;
  /** The kind's mark, which leads the title of a new tracker's form. */
  titleMark?: IconName | undefined;
  /** The panel's save is busy; the page sends one change at a time. */
  busy: boolean;
  /** This form's write is on the wire. */
  sending: boolean;
  /** Why the last save was refused. */
  problem: ListNotice | undefined;
}

/**
 * One tracker's form: a title naming the kind for a new one, the kind's
 * fields, Cancel, which closes it, and Save, which stays in view and off
 * until the fields differ and keep the config file's rules. Enter in a
 * field saves.
 */
export function TrackerForm({
  label,
  titleMark,
  busy,
  sending,
  problem,
  ...options
}: TrackerFormProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const form = useTrackerFormFacade(options);
  const titled = titleMark !== undefined;

  return (
    <form
      ref={form.formRef}
      aria-label={titled ? undefined : label}
      aria-labelledby={titled ? titleId : undefined}
      className={styles["form"]}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      {titled ? (
        <p className={styles["title"]} id={titleId}>
          <ProviderMark name={titleMark} />
          {label}
        </p>
      ) : undefined}
      {form.github ? (
        <SegmentedControl
          name="issue-source"
          legend={t("instance.trackers.field.issueSource")}
          showLegend
          value={form.source}
          options={form.sourceOptions}
          onChange={form.chooseSource}
          className={styles["source"]}
        />
      ) : null}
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
        dirty={form.changed}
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
