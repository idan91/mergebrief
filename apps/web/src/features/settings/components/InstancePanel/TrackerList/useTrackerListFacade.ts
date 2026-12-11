import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  TrackerEntryView,
  TrackerForm,
  TrackerSavedResponse,
  TrackersView,
} from "contract";
import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects, TrackerEntryRules, type TicketTracker } from "types";

import { ApiError, ApiErrorCodes } from "@web/data/apiFetch";
import type { InstanceConfigEntry } from "../../../types";
import {
  buildConnectionsQueryOptions,
  buildInstanceConfigQueryOptions,
  buildTrackersQueryOptions,
} from "../../../queries";
import { findConnectionService } from "../../../utils";
import { addTracker, changeTracker, removeTracker } from "../../../writes";
import type { ListNotice } from "../allowed-lists/types";
import { readServiceBadge } from "../connections/utils";
import type { SettingSaver } from "../setting-save/types";
import { explainValueSaveFailure } from "../value-save/utils";
import {
  KIND_CONNECTIONS,
  TRACKER_GONE,
  TRACKER_KINDS,
  TRACKER_SAVE_COPY,
} from "./consts";
import {
  TrackerFormModes,
  type OpenTrackerForm,
  type TrackerConnectionBadge,
  type TrackerKindChoice,
} from "./types";
import {
  describeTrackerLabel,
  isSiblingReposOnInFile,
  listTakenKinds,
  toTrackerRowView,
} from "./utils";

export interface TrackerListOptions {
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

/** A change or removal the server answers 404 named an entry another save changed or removed. */
function isGone(error: unknown): boolean {
  return error instanceof ApiError && error.code === ApiErrorCodes.NOT_FOUND;
}

/**
 * The instance's trackers: read while the sub-tab shows, one form open at a
 * time, and each add, change and removal sent through the panel's one save.
 * A row carries the badge of the Connection its kind reads through, from the
 * read the Connections list above shares.
 * An add or a change widens what runs read, so it asks for the passphrase
 * where one is set; a removal never does. Each save names the revision the
 * list was read at when it was asked for.
 */
export function useTrackerListFacade({
  siblingRepos,
  saver,
  shown,
}: TrackerListOptions) {
  const { t } = useTranslation();
  const formIdBase = useId();
  const fullHintId = `${formIdBase}-full`;
  const queryClient = useQueryClient();
  const trackersQuery = buildTrackersQueryOptions();
  const read = useQuery({ ...trackersQuery, enabled: shown });
  const connections = useQuery({
    ...buildConnectionsQueryOptions(),
    enabled: shown,
  });
  const [open, setOpen] = useState<OpenTrackerForm>();
  const [sending, setSending] = useState(false);
  const [removingId, setRemovingId] = useState<string>();
  const [problem, setProblem] = useState<ListNotice>();
  const [listProblem, setListProblem] = useState<ListNotice>();
  const [savedLine, setSavedLine] = useState("");
  const addRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement>(null);

  const view = read.data;
  const entries = view?.entries ?? [];
  const editingId =
    open?.mode === TrackerFormModes.EDIT ? open.entryId : undefined;
  const editing = entries.find((entry) => entry.id === editingId);
  // The entry being edited left the list: another save changed or removed it.
  const editedGone =
    editingId !== undefined && view !== undefined && editing === undefined;
  const full = entries.length >= TrackerEntryRules.MAX_TRACKERS;
  const takenKinds = listTakenKinds(entries);
  const addKinds: readonly TrackerKindChoice[] = TRACKER_KINDS.map((copy) => ({
    ...copy,
    unavailableReason: takenKinds.has(copy.kind)
      ? t("instance.trackers.kindTaken", { tracker: copy.name })
      : undefined,
  }));

  const addingCopy =
    open?.mode === TrackerFormModes.ADD
      ? TRACKER_KINDS.find((copy) => copy.kind === open.kind)
      : undefined;
  const adding =
    addingCopy === undefined
      ? undefined
      : {
          kind: addingCopy.kind,
          mark: addingCopy.mark,
          label: t("instance.trackers.form.add", { tracker: addingCopy.name }),
        };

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

  /** Closes the open form unsaved, and hands focus back to the control that opened it: the form's own Cancel leaves the page with it. */
  function cancel(): void {
    close();
    openerRef.current?.focus();
  }

  function toggleEdit(entryId: string, opener: HTMLElement): void {
    openerRef.current = opener;
    setProblem(undefined);
    setListProblem(undefined);
    setOpen(
      editingId === entryId
        ? undefined
        : { mode: TrackerFormModes.EDIT, entryId },
    );
  }

  /** Opens a new tracker's form for the kind the menu chose, over whichever form was open. */
  function startAdd(kind: TicketTracker): void {
    openerRef.current = addRef.current;
    setProblem(undefined);
    setListProblem(undefined);
    setOpen({ mode: TrackerFormModes.ADD, kind });
  }

  function readConnectionBadge(
    kind: TicketTracker,
  ): TrackerConnectionBadge | undefined {
    const type = KIND_CONNECTIONS[kind];
    const service =
      type === undefined ? undefined : findConnectionService(type);
    if (service === undefined || connections.data === undefined) {
      return undefined;
    }
    const badge = readServiceBadge(t, service, connections.data.connections);
    return {
      ...badge,
      title: t("instance.trackers.connectionTitle", { name: service.name }),
    };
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
        setSavedLine(
          t(
            replacedId === undefined
              ? "instance.trackers.added"
              : "instance.trackers.changed",
            { tracker: label },
          ),
        );
        close();
        addRef.current?.focus();
      },
      onFailed: (error) => {
        if (replacedId === undefined || !isGone(error)) {
          refuse(error, setProblem);
          return;
        }
        // The form's entry is gone; the notice outlives the form and the refetch.
        close();
        refuse(error, setListProblem);
        addRef.current?.focus();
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
        setSavedLine(t("instance.trackers.removed", { tracker: label }));
        if (editingId === entry.id) {
          close();
        }
        addRef.current?.focus();
      },
      onFailed: (error) => {
        refuse(error, setListProblem);
      },
    });
  }

  return {
    rows: view?.entries.map((entry) => {
      const row = toTrackerRowView(
        t,
        entry,
        readConnectionBadge(entry.tracker.kind),
      );
      return {
        entry,
        row,
        editing: entry.id === editingId,
        removing: entry.id === removingId,
        formId: `${formIdBase}-${entry.id}`,
        formLabel: t("instance.trackers.form.edit", { tracker: row.label }),
      };
    }),
    loading: shown && view === undefined && !read.isError,
    failed: read.isError && view === undefined,
    retrying: read.isFetching,
    retry: () => {
      void read.refetch();
    },
    /** The file turns siblingRepos on, but no GitHub tracker is stored for it to widen. */
    siblingReposIdle:
      view?.siblingRepos === false && isSiblingReposOnInFile(siblingRepos),
    full,
    fullHintId,
    fullHint: t("instance.trackers.full", {
      count: TrackerEntryRules.MAX_TRACKERS,
    }),
    addDescribedBy: full ? fullHintId : undefined,
    /** The new tracker whose form is open: its kind, its mark and the form's title. */
    adding,
    addKinds,
    empty: view !== undefined && entries.length === 0,
    editing,
    busy: saver.busy,
    sending,
    problem,
    /** A refusal that outlives its row or form: a removal's, or a change to a tracker that is gone. */
    listProblem: listProblem ?? (editedGone ? TRACKER_GONE : undefined),
    savedLine,
    addRef,
    toggleEdit,
    startAdd,
    cancel,
    save,
    remove,
  };
}
