import { decideLinkFetchEffect } from "contract";
import { useEffect, useRef, type RefObject } from "react";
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
import { NEW_HOST_ID_PREFIX } from "../HostList/consts";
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

/** Where focus goes once the form has drawn its next render. */
type FocusTarget =
  | { readonly kind: "host"; readonly id: string }
  | { readonly kind: "add" };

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

  /** An allowlist chosen with no host row gets an empty one to type in; focus stays on the mode. */
  function chooseMode(mode: LinkFetchMode): void {
    const needsRow =
      mode === LinkFetchModes.ALLOWLIST && draft.hosts.length === 0;
    const hosts = needsRow ? [buildHostRow()] : draft.hosts;
    edit({ ...draft, mode, hosts });
  }

  function buildHostRow() {
    addedHosts.current += 1;
    return { id: `${NEW_HOST_ID_PREFIX}${addedHosts.current}`, text: "" };
  }

  function addHost(): void {
    const host = buildHostRow();
    pendingFocus.current = { kind: "host", id: host.id };
    edit({ ...draft, hosts: [...draft.hosts, host] });
  }

  function editHost(id: string, text: string): void {
    const hosts = draft.hosts.map((host) =>
      host.id === id ? { id, text } : host,
    );
    edit({ ...draft, hosts });
  }

  function removeHost(id: string): void {
    const index = draft.hosts.findIndex((host) => host.id === id);
    const neighbour = draft.hosts[index + 1] ?? draft.hosts[index - 1];
    pendingFocus.current =
      neighbour === undefined
        ? { kind: "add" }
        : { kind: "host", id: neighbour.id };
    edit({ ...draft, hosts: draft.hosts.filter((host) => host.id !== id) });
  }

  function editBudget(budget: string): void {
    edit({ ...draft, budget });
  }

  function registerHostField(id: string, field: HTMLInputElement | null): void {
    if (field === null) {
      hostFields.current.delete(id);
    } else {
      hostFields.current.set(id, field);
    }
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
    addHost,
    editHost,
    removeHost,
    editBudget,
    registerHostField,
    submit,
    cancel: row.cancel,
    keepTheirs: row.keepTheirs,
    reviewOwn: row.reviewOwn,
  };
}
