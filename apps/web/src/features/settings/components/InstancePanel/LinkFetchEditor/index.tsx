import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  LinkFetchModes,
  type LinkFetchMode,
  type LinkFetchPolicy,
} from "types";

import {
  SegmentedControl,
  SegmentedDensities,
} from "@web/components/SegmentedControl";
import { LeftoverLines } from "../LeftoverLines";
import { NumberField, NumberKeypads } from "../NumberField";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { HostList } from "../HostList";
import {
  ALLOWLIST_HOSTS_COPY,
  MODE_HINT_KEYS,
  MODE_LABEL_KEYS,
} from "./consts";
import { useLinkFetchEditorFacade } from "./useLinkFetchEditorFacade";
import { describeHostProblem } from "./utils";
import styles from "./LinkFetchEditor.module.scss";

export interface LinkFetchEditorProps {
  /** The form as the config read holds it, with the read's revision. */
  saved: ValueReading<LinkFetchPolicy>;
  /** The config file's dotted keys still set for what this form saves, which are no longer read. */
  leftovers: readonly string[];
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

const MODE_ORDER: readonly LinkFetchMode[] = [
  LinkFetchModes.OFF,
  LinkFetchModes.ALLOWLIST,
  LinkFetchModes.PUBLIC,
];

/**
 * Link fetching as one form: the mode, the allowlist's hosts and the
 * character budget, under one Save. Enter in a field saves. After a save
 * that leaves the mode public, a note says what public reads.
 */
export function LinkFetchEditor({
  saved,
  leftovers,
  saver,
  refreshConfig,
}: LinkFetchEditorProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const budgetId = useId();
  const budgetHintId = useId();
  const modeRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useLinkFetchEditorFacade({
    saved,
    saver,
    refreshConfig,
    modeRef,
    addRef,
    saveRef,
  });
  const { draft, problems } = form;
  const modeOptions = MODE_ORDER.map((mode) => ({
    value: mode,
    label: t(MODE_LABEL_KEYS[mode]),
  }));
  const budgetProblem = problems?.badBudget
    ? t("instance.linkFetch.problem.budget")
    : undefined;

  return (
    <section aria-labelledby={headingId} className={styles["group"]}>
      <h2 className={styles["heading"]} id={headingId}>
        {t("instance.groups.links")}
      </h2>
      <LeftoverLines lines={leftovers} />
      <form
        noValidate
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
            legend={t("instance.key.linkFetchMode")}
            name="link-fetch-mode"
            options={modeOptions}
            showLegend
            value={draft.mode}
            onChange={form.chooseMode}
          />
          <p className={styles["hint"]}>{t(MODE_HINT_KEYS[draft.mode])}</p>
        </div>
        {draft.mode === LinkFetchModes.ALLOWLIST ? (
          <HostList
            addRef={addRef}
            copy={ALLOWLIST_HOSTS_COPY}
            badHostIds={problems?.badHostIds ?? new Set()}
            problem={describeHostProblem(t, problems)}
            rows={draft.hosts}
            onAdd={form.addHost}
            onEdit={form.editHost}
            onRegister={form.registerHostField}
            onRemove={form.removeHost}
          />
        ) : null}
        <div className={styles["budget"]}>
          <label className={styles["label"]} htmlFor={budgetId}>
            {t("instance.linkFetch.budgetLabel")}
          </label>
          <p className={styles["hint"]} id={budgetHintId}>
            {t("instance.linkFetch.budgetHint")}
          </p>
          <NumberField
            hintId={budgetHintId}
            id={budgetId}
            keypad={NumberKeypads.WHOLE}
            problem={budgetProblem}
            ref={null}
            unit={t("instance.linkFetch.budgetUnit")}
            value={draft.budget}
            onEdit={form.editBudget}
          />
        </div>
        <div className={styles["footer"]}>
          <SaveOutcome
            busy={saver.busy}
            dirty={form.dirty}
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
          <p className={styles["note"]} role="status">
            {form.savedPublic ? t("instance.linkFetch.publicNote") : null}
          </p>
        </div>
      </form>
    </section>
  );
}
