import { useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { setJiraLinkHosts } from "../../../writes";
import { useHostRows } from "../HostList/useHostRows";
import { isSameHosts, toHostRows } from "../HostList/utils";
import type { SettingSaver } from "../setting-save/types";
import type { ValueCodec, ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { LINK_HOSTS_SAVE_COPY } from "./consts";
import type { LinkHostsDraft } from "./types";
import {
  checkLinkHostsDraft,
  describeLinkHosts,
  readJiraLinkHosts,
  writeJiraLinkHosts,
} from "./utils";

const LINK_HOSTS_CODEC: ValueCodec<LinkHostsDraft, readonly string[]> = {
  readValue: readJiraLinkHosts,
  writeValue: writeJiraLinkHosts,
  isSameValue: isSameHosts,
  toDraft: toHostRows,
  parseDraft: checkLinkHostsDraft,
};

export interface JiraLinkHostsEditorOptions {
  readonly saved: ValueReading<readonly string[]>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  readonly addRef: RefObject<HTMLButtonElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

export function useJiraLinkHostsEditorFacade({
  saved,
  saver,
  refreshConfig,
  addRef,
  saveRef,
}: JiraLinkHostsEditorOptions) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const list = useValueSave({
    read: saved,
    codec: LINK_HOSTS_CODEC,
    saver,
    copy: LINK_HOSTS_SAVE_COPY,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.jiraLinkHosts.summary", {
        from: describeLinkHosts(t, from),
        to: describeLinkHosts(t, to),
      }),
    decideEffect: () => SaveEffects.NEITHER,
    send: async (hosts, readRevision) => {
      const answer = await setJiraLinkHosts({ hosts, readRevision });
      return { value: answer.hosts, revision: answer.revision };
    },
    // Closing the form hides its fields, so focus goes back to Edit.
    focusControl: () => {
      const control = open ? addRef : editRef;
      control.current?.focus();
    },
  });
  const { draft, dirty, edit, sending } = list;
  const checked = checkLinkHostsDraft(draft);
  const rows = useHostRows({ hosts: draft, onChange: edit, addRef });

  function submit(): void {
    list.save(saveRef.current ?? undefined);
  }

  /** A save on the wire keeps the form open. */
  function close(): void {
    if (sending) {
      return;
    }
    list.cancel();
    setOpen(false);
  }

  function toggle(): void {
    if (open) {
      close();
      return;
    }
    setOpen(true);
  }

  const stale =
    list.stale === undefined
      ? undefined
      : {
          theirs: describeLinkHosts(t, list.stale.theirs),
          mine: describeLinkHosts(t, list.stale.mine),
        };

  return {
    open,
    editRef,
    draft,
    dirty,
    /** Each rule the draft breaks; shown only once it differs from what is saved. */
    problems: dirty && !checked.ok ? checked.problems : undefined,
    savable: checked.ok,
    saved: list.saved,
    sending,
    stale,
    problem: list.problem,
    addHost: rows.addHost,
    editHost: rows.editHost,
    removeHost: rows.removeHost,
    registerHostField: rows.registerHostField,
    submit,
    close,
    toggle,
    keepTheirs: list.keepTheirs,
    reviewOwn: list.reviewOwn,
  };
}
