import { decideLinkFetchEffect } from "contract";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  LinkFetchModes,
  type LinkFetchMode,
  type LinkFetchPolicy,
} from "types";

import { setLinkFetch } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import type { ValueCodec, ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { useHostRows } from "../HostList/useHostRows";
import { LINK_FETCH_COPY } from "./consts";
import type { LinkFetchDraft } from "./types";
import {
  checkLinkFetchDraft,
  describeLinkFetch,
  describeLinkFetchChange,
  isSameLinkFetch,
  readLinkFetchValue,
  toLinkFetchDraft,
  toLinkFetchForm,
  writeLinkFetchValue,
} from "./utils";

const LINK_FETCH_CODEC: ValueCodec<LinkFetchDraft, LinkFetchPolicy> = {
  readValue: readLinkFetchValue,
  writeValue: writeLinkFetchValue,
  isSameValue: isSameLinkFetch,
  toDraft: toLinkFetchDraft,
  parseDraft: checkLinkFetchDraft,
};

export interface LinkFetchEditorOptions {
  readonly saved: ValueReading<LinkFetchPolicy>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  /** Holds the mode's options; focus lands on the chosen one. */
  readonly modeRef: RefObject<HTMLDivElement | null>;
  readonly addRef: RefObject<HTMLButtonElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

export function useLinkFetchEditorFacade({
  saved,
  saver,
  refreshConfig,
  modeRef,
  addRef,
  saveRef,
}: LinkFetchEditorOptions) {
  const { t } = useTranslation();
  const row = useValueSave({
    read: saved,
    codec: LINK_FETCH_CODEC,
    saver,
    copy: LINK_FETCH_COPY,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.linkFetch.summary", {
        from: describeLinkFetch(t, from),
        to: describeLinkFetch(t, to),
      }),
    readBack: (from, to) => describeLinkFetchChange(t, from, to),
    decideEffect: decideLinkFetchEffect,
    send: (policy, readRevision, passphrase) =>
      setLinkFetch(
        { value: toLinkFetchForm(policy), readRevision },
        passphrase,
      ),
    focusControl: () => {
      modeRef.current
        ?.querySelector<HTMLInputElement>("input[type='radio']:checked")
        ?.focus();
    },
  });
  const { draft, dirty, edit, saved: savedHere } = row;
  const checked = checkLinkFetchDraft(draft);
  const rows = useHostRows({
    hosts: draft.hosts,
    onChange: (hosts) => edit({ ...draft, hosts }),
    addRef,
  });

  /** An allowlist chosen with no host row gets an empty one to type in; focus stays on the mode. */
  function chooseMode(mode: LinkFetchMode): void {
    const needsRow =
      mode === LinkFetchModes.ALLOWLIST && draft.hosts.length === 0;
    const hosts = needsRow ? [rows.buildHostRow()] : draft.hosts;
    edit({ ...draft, mode, hosts });
  }

  function editBudget(budget: string): void {
    edit({ ...draft, budget });
  }

  function submit(): void {
    row.save(saveRef.current ?? undefined);
  }

  const stale =
    row.stale === undefined
      ? undefined
      : {
          theirs: describeLinkFetch(t, row.stale.theirs),
          mine: describeLinkFetch(t, row.stale.mine),
          detail: describeLinkFetchChange(t, row.stale.theirs, row.stale.mine),
        };

  return {
    draft,
    dirty,
    /** Each rule the draft breaks; shown only once it differs from what is saved. */
    problems: dirty && !checked.ok ? checked.problems : undefined,
    savable: checked.ok,
    saved: savedHere,
    /** A save just left link fetching public: the page says what that reads. */
    savedPublic: savedHere && row.stored.mode === LinkFetchModes.PUBLIC,
    sending: row.sending,
    stale,
    problem: row.problem,
    chooseMode,
    addHost: rows.addHost,
    editHost: rows.editHost,
    removeHost: rows.removeHost,
    editBudget,
    registerHostField: rows.registerHostField,
    submit,
    cancel: row.cancel,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
