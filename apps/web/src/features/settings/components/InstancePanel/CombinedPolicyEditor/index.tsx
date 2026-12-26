import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Checkbox } from "@web/components/Checkbox";
import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import { GeneratorFields } from "../GeneratorFields";
import { FieldColumn } from "../GeneratorForm/FieldColumn";
import { ModelInput } from "../GeneratorForm/ModelInput";
import type { StoredChoice } from "../GeneratorForm/types";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import { Repositories } from "./Repositories";
import {
  MODE_HINT_KEYS,
  MODE_LABEL_KEYS,
  MODE_ORDER,
  PROVIDER_OPTIONS,
} from "./consts";
import { useCombinedPolicyEditorFacade } from "./useCombinedPolicyEditorFacade";
import styles from "./CombinedPolicyEditor.module.scss";

export interface CombinedPolicyEditorProps {
  /** The brief generator, which explanations follow unless told otherwise. */
  generator: StoredChoice;
  /** The revision the config was read at. */
  revision: string;
  /** The panel's one save. */
  saver: SettingSaver;
  /** This sub-tab is the one shown; the form reads its data only then. */
  shown: boolean;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

/** When high-level explanations are generated, for which repositories and by which model, under one Save. */
export function CombinedPolicyEditor(props: CombinedPolicyEditorProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const modelId = useId();
  const modelLabelId = useId();
  const modelHintId = useId();
  const modeRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useCombinedPolicyEditorFacade({ ...props, modeRef, saveRef });
  const { draft, draftProblem } = form;
  const modeOptions = MODE_ORDER.map((mode) => ({
    value: mode,
    label: t(MODE_LABEL_KEYS[mode]),
  }));

  if (form.failed) {
    return <p role="status">{t("instance.combined.unavailable")}</p>;
  }
  if (form.loading) {
    return <p role="status">{t("instance.combined.loading")}</p>;
  }

  return (
    <section aria-labelledby={headingId} className={styles["group"]}>
      <h2 className={styles["heading"]} id={headingId}>
        {t("instance.combined.heading")}
      </h2>
      <form
        noValidate
        aria-labelledby={headingId}
        className={styles["card"]}
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        <div className={styles["mode"]} ref={modeRef}>
          <SegmentedControl
            className={styles["choice"]}
            density={SegmentedDensities.ROOMY}
            legend={t("instance.combined.modeLabel")}
            name="combined-mode"
            options={modeOptions}
            showLegend
            value={draft.mode}
            onChange={form.chooseMode}
          />
          <p className={styles["hint"]}>{t(MODE_HINT_KEYS[draft.mode])}</p>
        </div>
        <Repositories
          allRepositories={draft.allRepositories}
          failed={form.failedRepos}
          loading={form.loadingRepos}
          nameRepository={form.nameRepository}
          repoIds={draft.repositories}
          repos={form.repos}
          text={form.searchText}
          onEdit={form.editRepositories}
          onRetry={form.retryRepos}
          onScope={form.chooseScope}
          onType={form.setSearchText}
        />
        <Checkbox
          checked={draft.followsGenerator}
          onChange={form.followGenerator}
        >
          {t("instance.combined.follow")}
        </Checkbox>
        {draft.followsGenerator ? null : (
          <GeneratorFields
            effort={draft.route.effort}
            provider={draft.route.provider}
            providerOptions={PROVIDER_OPTIONS}
            onEffort={(effort) => form.editRoute({ effort })}
            onProvider={form.chooseProvider}
          >
            <FieldColumn
              controlId={modelId}
              label={t("instance.key.model")}
              labelId={modelLabelId}
              note={
                form.invalidModel ? (
                  <p className={styles["hint"]} id={modelHintId}>
                    {t("instance.combined.modelHint")}
                  </p>
                ) : undefined
              }
            >
              <ModelInput
                describedBy={form.invalidModel ? modelHintId : undefined}
                id={modelId}
                invalid={form.invalidModel}
                required
                value={draft.route.model}
                onChange={(model) => form.editRoute({ model })}
              />
            </FieldColumn>
          </GeneratorFields>
        )}
        {draftProblem === undefined ? null : (
          <p className={styles["hint"]} role="status">
            {t(draftProblem)}
          </p>
        )}
        <SaveOutcome
          busy={props.saver.busy}
          dirty={form.dirty}
          footer
          note={{
            live: true,
            text: form.syncing ? t("instance.combined.loading") : undefined,
          }}
          problem={form.problem}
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
    </section>
  );
}
