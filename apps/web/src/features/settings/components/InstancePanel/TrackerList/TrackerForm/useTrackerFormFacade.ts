import type { TrackerForm } from "contract";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { TicketTrackers, type TicketTracker } from "types";

import { useUnsavedComposerText } from "@web/hooks/useUnsavedComposerGuard";
import { FIELD_COPY, KIND_FIELDS } from "../consts";
import {
  type IssueSource,
  IssueSources,
  type TrackerDraft,
  type TrackerField,
} from "../types";
import {
  checkTrackerDraft,
  isDirtyTrackerDraft,
  toTrackerDraft,
} from "../utils";

export interface TrackerFormOptions {
  /** The stored tracker an Edit opened, or the kind whose add control opened a new one. */
  readonly saved: TrackerForm | TicketTracker;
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

/**
 * One tracker's fields, by its kind: a new tracker's from the menu that
 * opened the form, an edited one's own. Each field is checked by the config file's own rule as it
 * is typed, and a field is marked only once it differs from what the form
 * began with. Save stays off until the draft keeps every rule and is a
 * change: an edit that differs, or any new tracker, so GitHub Issues' blank
 * repository, which reads each pull request's own, saves as it opens.
 */
export function useTrackerFormFacade({
  saved,
  onSave,
  onClose,
}: TrackerFormOptions) {
  const { t } = useTranslation();
  const [base] = useState<TrackerDraft>(() => toTrackerDraft(saved));
  const [typedDraft, setDraft] = useState<TrackerDraft>(base);
  const github = base.kind === TicketTrackers.GITHUB;
  const [shared, setShared] = useState(base.issuesRepo !== "");
  // Switching back to the local repository must omit the override on save,
  // but preserve it if the operator returns to the shared option.
  const draft =
    github && !shared ? { ...typedDraft, issuesRepo: "" } : typedDraft;
  const source = shared ? IssueSources.SHARED : IssueSources.LOCAL;
  const needsRepository = github && shared && draft.issuesRepo.trim() === "";
  const sourceOptions = [
    {
      value: IssueSources.LOCAL,
      label: t("instance.trackers.line.ownRepository"),
    },
    {
      value: IssueSources.SHARED,
      label: t("instance.trackers.field.sharedRepository"),
    },
  ];
  const formRef = useRef<HTMLFormElement>(null);
  const firstFieldRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const dirty = isDirtyTrackerDraft(draft, base);
  const adding = typeof saved === "string";
  const changed = adding || dirty;
  const checked = checkTrackerDraft(draft);
  const guardId = useId();
  useUnsavedComposerText(guardId, dirty);

  useEffect(() => {
    const selected =
      formRef.current?.querySelector<HTMLInputElement>("input:checked");
    (selected ?? firstFieldRef.current)?.focus();
  }, []);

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

  function editField(field: TrackerField, text: string): void {
    setDraft((current) => ({ ...current, [field]: text }));
  }

  function chooseSource(value: IssueSource): void {
    setShared(value === IssueSources.SHARED);
  }

  function submit(): void {
    if (!changed || needsRepository || !checked.ok) {
      return;
    }
    onSave(checked.value, saveRef.current ?? undefined, guardId);
  }

  function cancel(): void {
    setDraft(base);
    onClose();
  }

  return {
    formRef,
    fields: github && !shared ? [] : fields,
    github,
    source,
    sourceOptions,
    chooseSource,
    dirty,
    /** The draft would save a change: an edit that differs, or a new tracker. */
    changed,
    savable: checked.ok && !needsRepository,
    saveRef,
    editField,
    submit,
    cancel,
  };
}
