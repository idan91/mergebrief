import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { setJiraLinkHosts } from "../../../writes";
import { NEW_HOST_ID_PREFIX } from "../HostList/consts";
import type { HostDraft } from "../HostList/types";
import type { SettingSaver } from "../setting-save/types";
import type { ValueCodec, ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { LINK_HOSTS_SAVE_COPY } from "./consts";
import type { LinkHostsDraft } from "./types";
import {
  checkLinkHostsDraft,
  describeLinkHosts,
  isSameHosts,
  readJiraLinkHosts,
  toLinkHostsDraft,
  writeJiraLinkHosts,
} from "./utils";

const LINK_HOSTS_CODEC: ValueCodec<LinkHostsDraft, readonly string[]> = {
  readValue: readJiraLinkHosts,
  writeValue: writeJiraLinkHosts,
  isSameValue: isSameHosts,
  toDraft: toLinkHostsDraft,
  parseDraft: checkLinkHostsDraft,
};

export interface JiraLinkHostsEditorOptions {
  readonly saved: ValueReading<readonly string[]>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  readonly addRef: RefObject<HTMLButtonElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

/** Where focus goes once the form has drawn its next render. */
type FocusTarget =
  | { readonly kind: "host"; readonly id: string }
  | { readonly kind: "add" };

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
  const pendingFocus = useRef<FocusTarget | undefined>(undefined);
  const hostFields = useRef(new Map<string, HTMLInputElement>());
  const addedHosts = useRef(0);

  // A control may only take focus once this render has drawn it.
  useEffect(() => {
    const target = pendingFocus.current;
    if (target === undefined) {
      return;
    }
    pendingFocus.current = undefined;
    if (target.kind === "host") {
      hostFields.current.get(target.id)?.focus();
      return;
    }
    addRef.current?.focus();
  });

  function addHost(): void {
    addedHosts.current += 1;
    const row: HostDraft = {
      id: `${NEW_HOST_ID_PREFIX}${addedHosts.current}`,
      text: "",
    };
    pendingFocus.current = { kind: "host", id: row.id };
    edit([...draft, row]);
  }

  function editHost(id: string, text: string): void {
    edit(draft.map((row) => (row.id === id ? { id, text } : row)));
  }

  function removeHost(id: string): void {
    const index = draft.findIndex((row) => row.id === id);
    const neighbour = draft[index + 1] ?? draft[index - 1];
    pendingFocus.current =
      neighbour === undefined
        ? { kind: "add" }
        : { kind: "host", id: neighbour.id };
    edit(draft.filter((row) => row.id !== id));
  }

  function registerHostField(id: string, field: HTMLInputElement | null): void {
    if (field === null) {
      hostFields.current.delete(id);
    } else {
      hostFields.current.set(id, field);
    }
  }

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
    addHost,
    editHost,
    removeHost,
    registerHostField,
    submit,
    close,
    toggle,
    keepTheirs: list.keepTheirs,
    reviewOwn: list.reviewOwn,
  };
}
