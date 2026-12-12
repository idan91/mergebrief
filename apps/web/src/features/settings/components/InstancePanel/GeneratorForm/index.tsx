import { useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Provider } from "types";

import { Dropdown } from "@web/components/Dropdown";
import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import type { UnknownValue } from "@web/utils/open-enum/types";
import { ProviderMark } from "../ProviderMark";
import { ProviderMarkSizes } from "../ProviderMark/types";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { FieldColumn } from "./FieldColumn";
import { ModelInput } from "./ModelInput";
import { ModelPicker } from "./ModelPicker";
import { PROVIDER_BRANDS } from "./consts";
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
  const providerLabelId = useId();
  const providerId = useId();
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
  const providerLabel = t("instance.key.provider");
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

  const options = form.providerOptions.map(({ provider, unavailableKey }) => (
    <Dropdown.Item
      key={provider}
      disabled={unavailableKey !== undefined}
      glyph={
        <ProviderMark
          name={PROVIDER_BRANDS[provider].mark}
          size={ProviderMarkSizes.INLINE}
        />
      }
      value={provider}
    >
      <span className={styles["option"]}>
        <span>{PROVIDER_BRANDS[provider].name}</span>
        {unavailableKey === undefined ? null : (
          <span className={styles["reason"]}>{t(unavailableKey)}</span>
        )}
      </span>
    </Dropdown.Item>
  ));
  const providerContent = form.mobile ? (
    <Dropdown.Content label={providerLabel} sheet>
      {options}
    </Dropdown.Content>
  ) : (
    <Dropdown.Content label={providerLabel}>{options}</Dropdown.Content>
  );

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
      <div className={styles["fields"]}>
        <FieldColumn
          controlId={providerId}
          label={providerLabel}
          labelId={providerLabelId}
        >
          <Dropdown value={draft.provider} onValueChange={form.chooseProvider}>
            <Dropdown.FieldTrigger
              describedBy={describedByProblem}
              glyph={
                brand === undefined ? undefined : (
                  <ProviderMark
                    name={brand.mark}
                    size={ProviderMarkSizes.INLINE}
                  />
                )
              }
              id={providerId}
              labelId={providerLabelId}
              placeholder={t("instance.generator.providerPlaceholder")}
              ref={providerRef}
            >
              {brand?.name}
            </Dropdown.FieldTrigger>
            {providerContent}
          </Dropdown>
        </FieldColumn>
        {model}
        <SegmentedControl
          className={styles["effort"]}
          density={SegmentedDensities.FIELD}
          legend={t("instance.key.effort")}
          name="generator-effort"
          options={form.effortOptions}
          showLegend
          value={form.effort}
          onChange={form.chooseEffort}
        />
      </div>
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
