import { ExplanationModes } from "brief-core/explanation-policy";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { Provider } from "types";

import type { UnknownValue } from "@web/utils/open-enum/types";
import type { StoredChoice } from "../GeneratorForm/types";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import { ChoiceGroup } from "./ChoiceGroup";
import { ModelChoice } from "./ModelChoice";
import { Repositories } from "./Repositories";
import { MODE_HINT_KEYS, MODE_LABEL_KEYS, MODE_ORDER } from "./consts";
import { useExplanationPolicyEditorFacade } from "./useExplanationPolicyEditorFacade";
import styles from "./ExplanationPolicyEditor.module.scss";

export interface ExplanationPolicyEditorProps {
  /** The brief generator, which explanations follow unless told otherwise. */
  generator: StoredChoice;
  /** The providers this instance runs, in picker order. */
  generatorProviders: readonly (Provider | UnknownValue)[];
  /** The custom address briefs reach their provider at, when the host sets one. */
  providerAddress: string | undefined;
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
export function ExplanationPolicyEditor(props: ExplanationPolicyEditorProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const modeRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useExplanationPolicyEditorFacade({ ...props, modeRef, saveRef });
  const { draft } = form;
  const on = draft.mode !== ExplanationModes.OFF;
  const modeOptions = MODE_ORDER.map((mode) => ({
    value: mode,
    label: t(MODE_LABEL_KEYS[mode]),
  }));
  const note = form.noteKey === undefined ? undefined : t(form.noteKey);

  if (form.failed) {
    return <p role="status">{t("instance.explanation.unavailable")}</p>;
  }
  if (form.loading) {
    return <p role="status">{t("instance.explanation.loading")}</p>;
  }

  return (
    <section aria-labelledby={headingId} className={styles["group"]}>
      <h2 className={styles["heading"]} id={headingId}>
        {t("instance.explanation.heading")}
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
        <ChoiceGroup
          groupRef={modeRef}
          hint={t(MODE_HINT_KEYS[draft.mode])}
          legend={t("instance.explanation.modeLabel")}
          name="explanation-mode"
          options={modeOptions}
          value={draft.mode}
          onChange={form.chooseMode}
        />
        {on ? (
          <>
            <div className={styles["part"]}>
              <Repositories
                allRepositories={draft.allRepositories}
                repoIds={draft.repositories}
                search={form.search}
                onEdit={form.editRepositories}
                onScope={form.chooseScope}
              />
            </div>
            <div className={styles["part"]}>
              <ModelChoice
                followsGenerator={draft.followsGenerator}
                generator={props.generator}
                providerAddress={props.providerAddress}
                providerOptions={form.providerOptions}
                invalidModel={form.invalidModel}
                route={draft.route}
                onEdit={form.editRoute}
                onFollow={form.followGenerator}
                onProvider={form.chooseProvider}
              />
            </div>
          </>
        ) : null}
        <SaveOutcome
          busy={props.saver.busy}
          dirty={form.dirty}
          footer
          note={{ live: true, text: note }}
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
