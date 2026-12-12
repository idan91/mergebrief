import { useId, useRef, useState } from "react";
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

/**
 * The Jira link hosts, under the Jira Connection's row: one line that
 * names the saved hosts, and Edit, which opens the form under it. The form
 * holds one field per custom domain, Add link host, Cancel and one Save;
 * Enter in a field saves. Closing it, from Cancel or from Edit, drops the
 * draft and leaves focus on Edit. It saves apart from the Jira token, so
 * changing a host never asks for the token again.
 */
export function JiraLinkHostsEditor({
  saved,
  saver,
  refreshConfig,
}: JiraLinkHostsEditorProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const formId = useId();
  const editRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useJiraLinkHostsEditorFacade({
    saved,
    saver,
    refreshConfig,
    addRef,
    saveRef,
  });

  function close(): void {
    if (form.sending) {
      return;
    }
    form.discard();
    setOpen(false);
    editRef.current?.focus();
  }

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
          <span className={styles["hosts"]} title={hosts}>
            {hosts}
          </span>
        </p>
        <div className={styles["action"]}>
          <Button
            aria-controls={formId}
            aria-expanded={open}
            aria-label={t("instance.jiraLinkHosts.editLabel")}
            ref={editRef}
            size={ButtonSizes.SM}
            onClick={() => {
              if (open) {
                close();
                return;
              }
              setOpen(true);
            }}
          >
            {t("instance.jiraLinkHosts.edit")}
          </Button>
        </div>
      </div>
      <form
        noValidate
        className={styles["form"]}
        hidden={!open}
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
          onCancel={close}
          onKeep={form.keepTheirs}
          onReview={form.reviewOwn}
        />
      </form>
    </div>
  );
}
