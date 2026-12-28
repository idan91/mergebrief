import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  TrackerEntryView,
  TrackerForm,
  TrackerSavedResponse,
  TrackersView,
} from "contract";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects, TrackerEntryRules, type TicketTracker } from "types";

import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import { useAnnouncer } from "@web/hooks/useAnnouncer";
import type { InstanceConfigEntry } from "../../../../types";
import {
  buildInstanceConfigQueryOptions,
  buildTrackersQueryOptions,
} from "../../../../queries";
import { addTracker, changeTracker, removeTracker } from "../../../../writes";
import type { ListNotice } from "../../allowed-lists/types";
import type { RemovalAsk } from "../../RemovalDialog/types";
import type { SettingSaver } from "../../setting-save/types";
import { hasReadFailedSince } from "../../utils";
import { explainValueSaveFailure } from "../../value-save/utils";
import {
  SINGLE_KINDS,
  TRACKER_CONFLICT,
  TRACKER_GONE,
  TRACKER_KINDS,
  TRACKER_SAVE_COPY,
} from "../consts";
import {
  TrackerFormModes,
  type OpenTrackerForm,
  type TrackerRowView,
  type TrackerKindCopy,
} from "../types";
import {
  clashesWithList,
  describeTrackerLabel,
  isFocusLost,
  isSiblingReposOnInFile,
  listTakenKinds,
  nameAddControl,
  nameEditControl,
  sayRemovalAsk,
  toTrackerRowView,
} from "../utils";

export interface TrackerEntriesOptions {
  /** The config file's siblingRepos row, as the config read holds it. */
  readonly siblingRepos: InstanceConfigEntry | undefined;
  readonly saver: SettingSaver;
  readonly shown: boolean;
}

/** The view with one entry replaced or added, as the save answered it. */
function writeSavedEntry(
  view: TrackersView,
  saved: TrackerSavedResponse,
  replacedId: string | undefined,
): TrackersView {
  const kept = view.entries.filter((entry) => entry.id !== replacedId);
  return {
    ...view,
    revision: saved.revision,
    entries: [...kept, saved.entry],
  };
}

/** A removal the Operator asked for, waiting on its confirmation. */
interface AskedRemoval {
  readonly entry: TrackerEntryView;
  readonly ask: RemovalAsk;
}

/** A change or removal the server answers 404 named an entry another save changed or removed. */
function isGone(error: unknown): boolean {
  return error instanceof ApiError && error.code === ApiErrorCodes.NOT_FOUND;
}

/** One stored tracker with what its line and its form need. */
export interface TrackerEntryRow {
  readonly entry: TrackerEntryView;
  readonly row: TrackerRowView;
  readonly editing: boolean;
  readonly removing: boolean;
  readonly formId: string;
  readonly formLabel: string;
  readonly editControl: string;
}

/** A tracker kind with its stored entries and its add control. */
export interface TrackerKindEntries extends TrackerKindCopy {
  readonly rows: readonly TrackerEntryRow[];
  /** The kind takes another tracker: Notion always, Jira and GitHub Issues until the list holds theirs. */
  readonly addable: boolean;
  readonly adding: boolean;
  readonly addControl: string;
  readonly addFormId: string;
  readonly addFormLabel: string;
}

export interface TrackerEntries {
  readonly kinds: readonly TrackerKindEntries[];
  /** The list has been read: an unread list says nothing about what is set up. */
  readonly read: boolean;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly retrying: boolean;
  readonly retry: () => void;
  /** The file turns siblingRepos on, but no GitHub tracker is stored for it to widen. */
  readonly siblingReposIdle: boolean;
  readonly full: boolean;
  readonly fullHintId: string;
  readonly fullHint: string;
  readonly busy: boolean;
  readonly sending: boolean;
  readonly problem: ListNotice | undefined;
  /** A refusal that outlives its row or form: a removal's, or a change to a tracker that is gone. */
  readonly listProblem: ListNotice | undefined;
  readonly listProblemLine: RefObject<HTMLParagraphElement | null>;
  readonly savedLine: string;
  readonly registerControl: (
    name: string,
    control: HTMLButtonElement | null,
  ) => void;
  readonly toggleEdit: (entryId: string, opener: HTMLElement) => void;
  readonly toggleAdd: (kind: TicketTracker, opener: HTMLElement) => void;
  readonly cancel: () => void;
  readonly save: (
    tracker: TrackerForm,
    opener: HTMLElement | undefined,
    guardId: string,
  ) => void;
  readonly askRemove: (entry: TrackerEntryView, opener: HTMLElement) => void;
  readonly keepRemoval: () => void;
  readonly confirmRemoval: () => void;
  /** The removal waiting on its confirmation. */
  readonly removalAsk: RemovalAsk | undefined;
}

/**
 * The instance's trackers, by kind: one form open at a time, each save through
 * the panel's one save at the revision read. An add or a change widens what
 * runs read, so it asks for the passphrase; a removal never does, and is
 * confirmed by name before the one removal is sent.
 * Focus: Cancel returns to the opener, a kept removal to its trash control; a
 * saved change lands on its row's Edit, a new board on Add board, a removal
 * on the kind's add control, an edited tracker gone on its notice.
 */
export function useTrackerEntries({
  siblingRepos,
  saver,
  shown,
}: TrackerEntriesOptions): TrackerEntries {
  const { t } = useTranslation();
  const formIdBase = useId();
  const fullHintId = `${formIdBase}-full`;
  const queryClient = useQueryClient();
  const trackersQuery = buildTrackersQueryOptions();
  const read = useQuery({ ...trackersQuery, enabled: shown });
  const [mountedAtMs] = useState(() => Date.now());
  const [open, setOpen] = useState<OpenTrackerForm>();
  const [sending, setSending] = useState(false);
  const [removingId, setRemovingId] = useState<string>();
  const [asked, setAsked] = useState<AskedRemoval>();
  const [problem, setProblem] = useState<ListNotice>();
  const [listProblem, setListProblem] = useState<ListNotice>();
  const { text: savedLine, announce: announceSaved } = useAnnouncer();
  const openerRef = useRef<HTMLElement>(null);
  const controls = useRef(new Map<string, HTMLButtonElement>());
  // The control a settled write hands focus to, until it is on the page.
  const awaitedControl = useRef<string>(undefined);
  const listProblemLine = useRef<HTMLParagraphElement>(null);

  const view = read.data;
  const entries = view?.entries ?? [];
  const editingId =
    open?.mode === TrackerFormModes.EDIT ? open.entryId : undefined;
  const editing = entries.find((entry) => entry.id === editingId);
  // The entry being edited left the list: another save changed or removed it.
  const editedGone =
    editingId !== undefined && view !== undefined && editing === undefined;
  const failed = hasReadFailedSince(read, mountedAtMs);
  const full = entries.length >= TrackerEntryRules.MAX_TRACKERS;
  const takenKinds = listTakenKinds(entries);
  const addingKind =
    open?.mode === TrackerFormModes.ADD ? open.kind : undefined;

  useEffect(() => {
    const line = listProblemLine.current;
    if (!editedGone || line === null) {
      return;
    }
    if (isFocusLost(line.ownerDocument.activeElement)) {
      line.focus();
    }
  }, [editedGone]);

  function takeFocus(control: HTMLButtonElement): void {
    awaitedControl.current = undefined;
    control.focus();
  }

  /** Hands focus to a named control now, or once it is on the page. */
  function focusControl(name: string): void {
    const control = controls.current.get(name);
    if (control === undefined) {
      awaitedControl.current = name;
      return;
    }
    takeFocus(control);
  }

  function registerControl(
    name: string,
    control: HTMLButtonElement | null,
  ): void {
    if (control === null) {
      controls.current.delete(name);
      return;
    }
    controls.current.set(name, control);
    if (awaitedControl.current !== name) {
      return;
    }
    // The wait ends here either way: a control that arrives after the reader
    // moved on must not pull focus out of what they are doing.
    awaitedControl.current = undefined;
    if (isFocusLost(control.ownerDocument.activeElement)) {
      control.focus();
    }
  }

  function settle(): void {
    void queryClient.invalidateQueries({ queryKey: trackersQuery.queryKey });
    void queryClient.invalidateQueries({
      queryKey: buildInstanceConfigQueryOptions().queryKey,
    });
  }

  function close(): void {
    setOpen(undefined);
    setProblem(undefined);
  }

  /**
   * Closes the open form unsaved, and hands focus back to the control that
   * opened it: the form's own Cancel leaves the page with it. An add form
   * held after a re-read showed its kind taken has lost its Add control, so
   * focus goes to the Edit of the tracker that took the kind.
   */
  function cancel(): void {
    const heldKind = addingKind;
    close();
    const opener = openerRef.current;
    if (opener?.isConnected === true) {
      opener.focus();
      return;
    }
    const taker = entries.find((entry) => entry.tracker.kind === heldKind);
    if (taker !== undefined) {
      focusControl(nameEditControl(taker.id));
    }
  }

  function toggleEdit(entryId: string, opener: HTMLElement): void {
    awaitedControl.current = undefined;
    openerRef.current = opener;
    setProblem(undefined);
    setListProblem(undefined);
    setOpen(
      editingId === entryId
        ? undefined
        : { mode: TrackerFormModes.EDIT, entryId },
    );
  }

  /** Opens a new tracker's form under its kind's row, over whichever form was open; the kind's own add control closes it again. */
  function toggleAdd(kind: TicketTracker, opener: HTMLElement): void {
    awaitedControl.current = undefined;
    openerRef.current = opener;
    setProblem(undefined);
    setListProblem(undefined);
    setOpen(
      addingKind === kind ? undefined : { mode: TrackerFormModes.ADD, kind },
    );
  }

  function refuse(error: unknown, setNotice: (notice: ListNotice) => void) {
    setNotice(explainValueSaveFailure(error, TRACKER_SAVE_COPY));
    settle();
  }

  function save(
    tracker: TrackerForm,
    opener: HTMLElement | undefined,
    guardId: string,
  ): void {
    if (view === undefined || saver.busy) {
      return;
    }
    const readRevision = view.revision;
    const replacedId = editing?.id;
    if (clashesWithList(tracker, entries, replacedId)) {
      setProblem(TRACKER_CONFLICT);
      return;
    }
    const { kind } = tracker;
    const label = describeTrackerLabel(tracker);
    const body = { tracker, readRevision };
    setProblem(undefined);
    saver.submit({
      guardId,
      summary: t(
        replacedId === undefined
          ? "instance.trackers.summary.add"
          : "instance.trackers.summary.change",
        { tracker: label },
      ),
      effect: SaveEffects.LOOSENING,
      opener,
      send: async (passphrase) => {
        setSending(true);
        try {
          return replacedId === undefined
            ? await addTracker(body, passphrase)
            : await changeTracker(replacedId, body, passphrase);
        } finally {
          setSending(false);
        }
      },
      onSaved: (answer) => {
        queryClient.setQueryData(trackersQuery.queryKey, (current) =>
          current === undefined
            ? undefined
            : writeSavedEntry(current, answer, replacedId),
        );
        settle();
        announceSaved(
          t(
            replacedId === undefined
              ? "instance.trackers.added"
              : "instance.trackers.changed",
            { tracker: label },
          ),
        );
        close();
        // A kind the list holds once has no add control left to land on.
        const landsOnRow = replacedId !== undefined || SINGLE_KINDS.has(kind);
        focusControl(
          landsOnRow ? nameEditControl(answer.entry.id) : nameAddControl(kind),
        );
      },
      onFailed: (error) => {
        if (replacedId === undefined || !isGone(error)) {
          refuse(error, setProblem);
          return;
        }
        // The form's entry is gone; the notice outlives the form and the refetch.
        close();
        refuse(error, setListProblem);
        focusControl(nameAddControl(kind));
      },
    });
  }

  function remove(entry: TrackerEntryView, opener: HTMLElement): void {
    if (view === undefined || saver.busy) {
      return;
    }
    const removal = { entryId: entry.id, readRevision: view.revision };
    const label = describeTrackerLabel(entry.tracker);
    setListProblem(undefined);
    saver.submit({
      summary: t("instance.trackers.summary.remove", { tracker: label }),
      effect: SaveEffects.TIGHTENING,
      opener,
      send: async () => {
        setRemovingId(entry.id);
        try {
          return await removeTracker(removal);
        } finally {
          setRemovingId(undefined);
        }
      },
      onSaved: (answer) => {
        queryClient.setQueryData(trackersQuery.queryKey, (current) =>
          current === undefined
            ? undefined
            : {
                ...current,
                revision: answer.revision,
                entries: current.entries.filter((kept) => kept.id !== entry.id),
              },
        );
        settle();
        announceSaved(t("instance.trackers.removed", { tracker: label }));
        if (editingId === entry.id) {
          close();
        }
        focusControl(nameAddControl(entry.tracker.kind));
      },
      onFailed: (error) => {
        refuse(error, setListProblem);
      },
    });
  }

  /** Opens the confirmation for `entry`'s removal; nothing is sent yet. */
  function askRemove(entry: TrackerEntryView, opener: HTMLElement): void {
    if (view === undefined || saver.busy) {
      return;
    }
    setAsked({ entry, ask: sayRemovalAsk(t, entry.tracker, opener) });
  }

  /** Closes the confirmation unsent; the dialog hands focus back to the trash control. */
  function keepRemoval(): void {
    setAsked(undefined);
  }

  /** Closes the confirmation and sends its removal, once. */
  function confirmRemoval(): void {
    if (asked === undefined) {
      return;
    }
    setAsked(undefined);
    remove(asked.entry, asked.ask.opener);
  }

  const kinds = TRACKER_KINDS.map((copy) => ({
    ...copy,
    rows: entries
      .filter((entry) => entry.tracker.kind === copy.kind)
      .map((entry) => {
        const row = toTrackerRowView(t, entry);
        return {
          entry,
          row,
          editing: entry.id === editingId,
          removing: entry.id === removingId,
          formId: `${formIdBase}-${entry.id}`,
          formLabel: t("instance.trackers.form.edit", { tracker: row.label }),
          editControl: nameEditControl(entry.id),
        };
      }),
    addable: view !== undefined && !takenKinds.has(copy.kind),
    adding: addingKind === copy.kind,
    addControl: nameAddControl(copy.kind),
    addFormId: `${formIdBase}-add-${copy.kind}`,
    addFormLabel: t(copy.addFormKey, { tracker: copy.name }),
  }));

  return {
    kinds,
    read: view !== undefined,
    loading: shown && view === undefined && !failed,
    failed,
    retrying: read.isFetching,
    retry: () => {
      void read.refetch();
    },
    siblingReposIdle:
      view?.siblingRepos === false && isSiblingReposOnInFile(siblingRepos),
    full,
    fullHintId,
    fullHint: t("instance.trackers.full", {
      count: TrackerEntryRules.MAX_TRACKERS,
    }),
    busy: saver.busy,
    sending,
    problem,
    listProblem: listProblem ?? (editedGone ? TRACKER_GONE : undefined),
    listProblemLine,
    savedLine,
    registerControl,
    toggleEdit,
    toggleAdd,
    cancel,
    save,
    askRemove,
    keepRemoval,
    confirmRemoval,
    removalAsk: asked?.ask,
  };
}

/** The trackers as the Connections list draws them under each tracker service's row. */
