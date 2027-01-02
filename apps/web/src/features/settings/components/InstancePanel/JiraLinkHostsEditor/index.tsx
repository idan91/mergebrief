import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button, ButtonSizes } from "@web/components/Button";
import { HostList } from "../HostList";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { HOSTS_JOINER, LINK_HOSTS_COPY } from "./consts";
import { useJiraLinkHostsEditorFacade } from "./useJiraLinkHostsEditorFacade";
import { describeLinkHostsProblem, listRefusedHostIds } from "./utils";
import styles from "./JiraLinkHostsEditor.module.scss";

export interface JiraLinkHostsEditorProps {
  /** The list as the config read holds it, with the read's revision. */
  saved: ValueReading<readonly string[]>;
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

export function JiraLinkHostsEditor({
  saved,
  saver,
  refreshConfig,
}: JiraLinkHostsEditorProps) {
  const { t } = useTranslation();
  const formId = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useJiraLinkHostsEditorFacade({
    saved,
    saver,
    refreshConfig,
    addRef,
    saveRef,
  });

  const hosts =
    saved.value.length === 0
      ? t("instance.jiraLinkHosts.none")
      : saved.value.join(HOSTS_JOINER);

  return (
    <div>
      <div className={styles["summary"]}>
        <p className={styles["line"]}>
          <span className={styles["label"]}>
            {t("instance.jiraLinkHosts.rowLabel")}
          </span>
          <span className={styles["hosts"]}>{hosts}</span>
        </p>
        <div className={styles["action"]}>
          <Button
            aria-controls={formId}
            aria-expanded={form.open}
            aria-label={t("instance.jiraLinkHosts.editLabel")}
            ref={form.editRef}
            size={ButtonSizes.SM}
            onClick={form.toggle}
          >
            {t("instance.jiraLinkHosts.edit")}
          </Button>
        </div>
      </div>
      <form
        noValidate
        className={styles["form"]}
        hidden={!form.open}
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          form.submit();
        }}
      >
        <HostList
          addRef={addRef}
          badHostIds={listRefusedHostIds(form.problems)}
          copy={LINK_HOSTS_COPY}
          problem={describeLinkHostsProblem(t, form.problems)}
          rows={form.draft}
          onAdd={form.addHost}
          onEdit={form.editHost}
          onRegister={form.registerHostField}
          onRemove={form.removeHost}
        />
        <SaveOutcome
          busy={saver.busy}
          dirty={form.dirty}
          footer
          holdsCancel
          problem={form.problem}
          savable={form.savable}
          saved={form.saved}
          saveRef={saveRef}
          sending={form.sending}
          stale={form.stale}
          onCancel={form.close}
          onKeep={form.keepTheirs}
          onReview={form.reviewOwn}
        />
      </form>
    </div>
  );
}
