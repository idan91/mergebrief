import type { TrackerForm } from "contract";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { TicketTrackers, type TicketTracker } from "types";

import type { SegmentedOption } from "@web/components/SegmentedControl";
import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { FIELD_COPY, KIND_FIELDS, TRACKER_KINDS } from "../consts";
import type { TrackerDraft, TrackerField } from "../types";
import {
  checkTrackerDraft,
  isDirtyTrackerDraft,
  toTrackerDraft,
} from "../utils";

export interface TrackerFormOptions {
  /** The stored tracker an Edit opened; absent for a new one. */
  readonly saved: TrackerForm | undefined;
  /** The kinds another entry already holds once. */
  readonly takenKinds: ReadonlySet<TicketTracker>;
  /** `guardId` names the form's leave-warning registration, which holds the change. */
  readonly onSave: (
    tracker: TrackerForm,
    opener: HTMLElement | undefined,
    guardId: string,
  ) => void;
  readonly onClose: () => void;
}

/** One field as the form shows it: its copy resolved, what was typed, and the rule it breaks. */
export interface TrackerFieldView {
  readonly field: TrackerField;
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  /** Empty while the field keeps its rule or has not been typed in. */
  readonly problem: string;
  /** The first field takes focus when the form opens. */
  readonly inputRef: Ref<HTMLInputElement>;
}

/** The first kind a new tracker may be; Notion is never taken, since the list holds any number of its boards. */
function pickFirstKind(takenKinds: ReadonlySet<TicketTracker>): TicketTracker {
  const free = TRACKER_KINDS.find(({ kind }) => !takenKinds.has(kind));
  return free?.kind ?? TicketTrackers.NOTION;
}

/**
 * One tracker's fields: a new tracker picks its kind first, an edited one
 * keeps its own. Each field is checked by the config file's own rule as it
 * is typed, and a field is marked only once it differs from what the form
 * began with. Save stays off until the draft differs and keeps every rule.
 */
export function useTrackerFormFacade({
  saved,
  takenKinds,
  onSave,
  onClose,
}: TrackerFormOptions) {
  const { t } = useTranslation();
  const [base] = useState<TrackerDraft>(() =>
    toTrackerDraft(saved ?? pickFirstKind(takenKinds)),
  );
  const [draft, setDraft] = useState<TrackerDraft>(base);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const dirty = isDirtyTrackerDraft(draft, base);
  const checked = checkTrackerDraft(draft);
  const guardId = useId();
  useUnsavedComposerText(guardId, dirty);

  useEffect(() => {
    firstFieldRef.current?.focus();
  }, []);

  const kindOptions: readonly SegmentedOption<TicketTracker>[] =
    TRACKER_KINDS.map(({ kind, name }) => {
      if (!takenKinds.has(kind)) {
        return { value: kind, label: name };
      }
      const unavailableReason = t("instance.trackers.kindTaken", {
        tracker: name,
      });
      return { value: kind, label: name, unavailableReason };
    });

  const fields: readonly TrackerFieldView[] = KIND_FIELDS[draft.kind].map(
    (field, index) => {
      const copy = FIELD_COPY[field];
      const typed = draft[field] !== base[field];
      const broken = !checked.ok && checked.badFields.has(field);
      return {
        field,
        label: t(copy.label),
        hint: t(copy.hint),
        value: draft[field],
        problem: typed && broken ? t(copy.problem) : "",
        inputRef: index === 0 ? firstFieldRef : null,
      };
    },
  );

  function chooseKind(kind: TicketTracker): void {
    if (takenKinds.has(kind)) {
      return;
    }
    setDraft(toTrackerDraft(kind));
  }

  function editField(field: TrackerField, text: string): void {
    setDraft((current) => ({ ...current, [field]: text }));
  }

  function submit(): void {
    if (!dirty || !checked.ok) {
      return;
    }
    onSave(checked.value, saveRef.current ?? undefined, guardId);
  }

  function cancel(): void {
    setDraft(base);
    onClose();
  }

  return {
    kind: draft.kind,
    kindOptions,
    choosesKind: saved === undefined,
    fields,
    dirty,
    savable: checked.ok,
    saveRef,
    chooseKind,
    editField,
    submit,
    cancel,
  };
}
