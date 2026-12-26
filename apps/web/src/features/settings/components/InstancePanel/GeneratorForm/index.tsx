import { useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Provider } from "types";

import { GeneratorFields } from "../GeneratorFields";
import type { UnknownValue } from "@web/utils/open-enum/types";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { FieldColumn } from "./FieldColumn";
import { ModelInput } from "./ModelInput";
import { ModelPicker } from "./ModelPicker";
import { useGeneratorFormFacade } from "./useGeneratorFormFacade";
import type { StoredChoice } from "./types";
import { findConnectionType, isModelRequired } from "./utils";
import styles from "./GeneratorForm.module.scss";

export interface GeneratorFormProps {
  /** The choice as the config read holds it, none where the stored row cannot be read, with the read's revision. */
  saved: ValueReading<StoredChoice>;
  /** The providers this instance runs, in picker order. */
  providers: readonly (Provider | UnknownValue)[];
  /** The Generation sub-tab is the one shown; the form reads its data only then. */
  shown: boolean;
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

/** The provider, its model and its effort as one card an Operator saves at once. Save stays in view, off until the choice differs from the saved one. */
export function GeneratorForm({
  saved,
  providers,
  shown,
  saver,
  refreshConfig,
}: GeneratorFormProps) {
  const { t } = useTranslation();
  const modelLabelId = useId();
  const modelId = useId();
  const modelHintId = useId();
  const problemId = useId();
  const sentenceId = useId();
  const refusalId = useId();
  const unreadableId = useId();
  const providerRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useGeneratorFormFacade({
    saved,
    providers,
    shown,
    saver,
    refreshConfig,
    providerRef,
    saveRef,
  });
  const { draft, brand } = form;
  const chosen = draft.provider;
  const type = chosen === undefined ? undefined : findConnectionType(chosen);
  const required = chosen !== undefined && isModelRequired(chosen);
  const problemShown = form.draftProblem !== undefined;
  const describedByProblem = problemShown ? problemId : undefined;
  const formNotes = [
    form.unreadable ? unreadableId : undefined,
    // The sentence goes with Save while a stale refusal shows its two values.
    form.stale === undefined ? sentenceId : undefined,
    form.problem === undefined ? undefined : refusalId,
  ];
  const formNoteIds = formNotes.filter((id) => id !== undefined);
  const formDescribedBy =
    formNoteIds.length === 0 ? undefined : formNoteIds.join(" ");
  const modelDescribedBy = problemShown
    ? `${modelHintId} ${problemId}`
    : modelHintId;

  let model: ReactNode = (
    <FieldColumn
      controlId={modelId}
      label={t("instance.key.model")}
      labelId={modelLabelId}
      note={
        <p className={styles["hint"]} id={modelHintId}>
          {t("instance.generator.modelTyped")}
        </p>
      }
    >
      <ModelInput
        describedBy={modelDescribedBy}
        id={modelId}
        invalid={form.invalid}
        required={required}
        value={draft.model}
        onChange={form.editModel}
      />
    </FieldColumn>
  );
  if (type !== undefined && brand !== undefined) {
    model = (
      <ModelPicker
        key={type}
        invalid={form.invalid}
        name={brand.name}
        problemId={describedByProblem}
        required={required}
        shown={shown}
        type={type}
        value={draft.model}
        onChange={form.editModel}
      />
    );
  }

  return (
    <form
      aria-describedby={formDescribedBy}
      aria-label={t("instance.groups.generator")}
      className={styles["card"]}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        form.submit();
      }}
    >
      {form.unreadable ? (
        <p className={styles["unreadable"]} id={unreadableId}>
          {t("instance.generator.unreadable")}
        </p>
      ) : null}
      <GeneratorFields
        provider={chosen}
        effort={form.effort}
        providerRef={providerRef}
        problemId={describedByProblem}
        providerOptions={form.providerOptions}
        onProvider={form.chooseProvider}
        onEffort={form.chooseEffort}
      >
        {model}
      </GeneratorFields>
      {problemShown ? (
        <p aria-hidden className={styles["problem"]} id={problemId}>
          {form.draftProblem}
        </p>
      ) : null}
      <p aria-live="polite" className="sr-only" role="status">
        {form.draftProblem}
      </p>
      <SaveOutcome
        busy={saver.busy}
        dirty={form.dirty}
        footer
        note={{ id: sentenceId, text: t("instance.generator.together") }}
        problem={form.problem}
        problemId={refusalId}
        savable={!form.invalid}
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
