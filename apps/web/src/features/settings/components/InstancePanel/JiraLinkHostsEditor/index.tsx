import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { HostList } from "../HostList";
import { LeftoverLines } from "../LeftoverLines";
import { SaveOutcome } from "../SaveOutcome";
import type { SettingSaver } from "../setting-save/types";
import type { ValueReading } from "../value-save/types";
import { LINK_HOSTS_COPY } from "./consts";
import { useJiraLinkHostsEditorFacade } from "./useJiraLinkHostsEditorFacade";
import { describeLinkHostsProblem, listRefusedHostIds } from "./utils";
import styles from "./JiraLinkHostsEditor.module.scss";

export interface JiraLinkHostsEditorProps {
  /** The list as the config read holds it, with the read's revision. */
  saved: ValueReading<readonly string[]>;
  /** The config file's dotted keys still set for what this form saves, which are no longer read. */
  leftovers: readonly string[];
  /** The panel's one save. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
}

/**
 * The Jira link hosts as one form under the Connections: one field per
 * custom domain, Add link host, and one Save. Enter in a field saves. It
 * saves apart from the Jira token, so changing a host never asks for the
 * token again.
 */
export function JiraLinkHostsEditor({
  saved,
  leftovers,
  saver,
  refreshConfig,
}: JiraLinkHostsEditorProps) {
  const { t } = useTranslation();
  const addRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const form = useJiraLinkHostsEditorFacade({
    saved,
    saver,
    refreshConfig,
    addRef,
    saveRef,
  });

  return (
    <form
      noValidate
      className={styles["card"]}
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
      <LeftoverLines lines={leftovers} />
      <SaveOutcome
        busy={saver.busy}
        dirty={form.dirty}
        footer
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
  );
}
