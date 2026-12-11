import type { AttachmentLimitsForm } from "contract";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { SaveEffects } from "types";

import { setAttachmentLimits } from "../../../writes";
import type { SettingSaver } from "../setting-save/types";
import type { ValueCodec, ValueReading } from "../value-save/types";
import { useValueSave } from "../value-save/useValueSave";
import { ATTACHMENT_LIMITS_COPY } from "./consts";
import type { AttachmentLimitField, AttachmentLimitsDraft } from "./types";
import {
  describeAttachmentLimits,
  isSameAttachmentLimits,
  listBadFields,
  parseAttachmentLimitsDraft,
  readAttachmentLimits,
  toAttachmentLimitsDraft,
  writeAttachmentLimits,
} from "./utils";

export interface AttachmentLimitsEditorOptions {
  readonly saved: ValueReading<AttachmentLimitsForm>;
  readonly saver: SettingSaver;
  readonly refreshConfig: () => Promise<boolean>;
  /** The form's first field, where focus lands after a save, a cancel, Keep and Review. */
  readonly firstFieldRef: RefObject<HTMLInputElement | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
}

const ATTACHMENT_LIMITS_CODEC: ValueCodec<
  AttachmentLimitsDraft,
  AttachmentLimitsForm
> = {
  readValue: readAttachmentLimits,
  writeValue: writeAttachmentLimits,
  isSameValue: isSameAttachmentLimits,
  toDraft: toAttachmentLimitsDraft,
  parseDraft: parseAttachmentLimitsDraft,
};

/**
 * The four attachment limits as one form under one Save. No limit moves the
 * guard, so the save never asks for the host passphrase; the api holds the
 * next upload or media read to the saved limits.
 */
export function useAttachmentLimitsEditorFacade({
  saved,
  saver,
  refreshConfig,
  firstFieldRef,
  saveRef,
}: AttachmentLimitsEditorOptions) {
  const { t } = useTranslation();

  const form = useValueSave({
    read: saved,
    codec: ATTACHMENT_LIMITS_CODEC,
    saver,
    copy: ATTACHMENT_LIMITS_COPY,
    refreshConfig,
    summarise: (from, to) =>
      t("instance.attachments.summary", {
        from: describeAttachmentLimits(t, from),
        to: describeAttachmentLimits(t, to),
      }),
    decideEffect: () => SaveEffects.NEITHER,
    send: (value, readRevision) => setAttachmentLimits({ value, readRevision }),
    focusControl: () => {
      firstFieldRef.current?.focus();
    },
  });

  function editField(field: AttachmentLimitField, text: string): void {
    form.edit({ ...form.draft, [field]: text });
  }

  function submit(): void {
    form.save(saveRef.current ?? undefined);
  }

  const stale =
    form.stale === undefined
      ? undefined
      : {
          theirs: describeAttachmentLimits(t, form.stale.theirs),
          mine: describeAttachmentLimits(t, form.stale.mine),
        };

  return {
    draft: form.draft,
    dirty: form.dirty,
    /** The fields the server would refuse; shown only once the form differs from what is saved. */
    badFields: form.dirty
      ? listBadFields(form.draft)
      : new Set<AttachmentLimitField>(),
    invalid: form.invalid,
    saved: form.saved,
    sending: form.sending,
    problem: form.problem,
    stale,
    editField,
    submit,
    cancel: form.cancel,
    keepTheirs: form.keepTheirs,
    reviewOwn: form.reviewOwn,
  };
}
