import { AttachmentLimitBounds, type AttachmentLimitsForm } from "contract";
import type { TFunction } from "i18next";
import { ConfigValueTypes, InstanceConfigKeys } from "types";

import type { InstanceConfigEntry } from "../../../types";
import type { ParsedDraft, SavedValue } from "../value-save/types";
import { withEntryValue } from "../value-save/utils";
import { ATTACHMENT_LIMIT_FIELDS } from "./consts";
import type { AttachmentLimitField, AttachmentLimitsDraft } from "./types";

const WHOLE_NUMBER = /^\d+$/;

/** The least a field may hold, as the server's own rule has it. */
export function readFieldMinimum(field: AttachmentLimitField): number {
  return field === "quotaMb"
    ? AttachmentLimitBounds.MIN_QUOTA_MB
    : AttachmentLimitBounds.MIN_VALUE;
}

function parseLimit(
  text: string,
  field: AttachmentLimitField,
): number | undefined {
  const trimmed = text.trim();
  const limit = WHOLE_NUMBER.test(trimmed) ? Number(trimmed) : Number.NaN;
  const valid = Number.isSafeInteger(limit) && limit >= readFieldMinimum(field);
  return valid ? limit : undefined;
}

export function toAttachmentLimitsDraft(
  limits: AttachmentLimitsForm,
): AttachmentLimitsDraft {
  return {
    quotaFiles: String(limits.quotaFiles),
    quotaMb: String(limits.quotaMb),
    quotaWindowMinutes: String(limits.quotaWindowMinutes),
    mediaMaxMb: String(limits.mediaMaxMb),
  };
}

/** The fields whose text the server would refuse. */
export function listBadFields(
  draft: AttachmentLimitsDraft,
): ReadonlySet<AttachmentLimitField> {
  const bad = ATTACHMENT_LIMIT_FIELDS.filter(
    ({ field }) => parseLimit(draft[field], field) === undefined,
  ).map(({ field }) => field);
  return new Set(bad);
}

/** The four limits the form would save, each a whole number of at least its minimum. */
export function parseAttachmentLimitsDraft(
  draft: AttachmentLimitsDraft,
): ParsedDraft<AttachmentLimitsForm> {
  const quotaFiles = parseLimit(draft.quotaFiles, "quotaFiles");
  const quotaMb = parseLimit(draft.quotaMb, "quotaMb");
  const quotaWindowMinutes = parseLimit(
    draft.quotaWindowMinutes,
    "quotaWindowMinutes",
  );
  const mediaMaxMb = parseLimit(draft.mediaMaxMb, "mediaMaxMb");
  if (
    quotaFiles === undefined ||
    quotaMb === undefined ||
    quotaWindowMinutes === undefined ||
    mediaMaxMb === undefined
  ) {
    return { ok: false };
  }
  return {
    ok: true,
    value: { quotaFiles, quotaMb, quotaWindowMinutes, mediaMaxMb },
  };
}

function readNumber(
  keys: readonly InstanceConfigEntry[],
  configKey: string,
): number | undefined {
  const value = keys.find((entry) => entry.key === configKey)?.value;
  return value?.type === ConfigValueTypes.SCALAR &&
    typeof value.scalar === "number"
    ? value.scalar
    : undefined;
}

/** The four limits the config read holds; absent when a key is missing or holds what this bundle cannot read. */
export function readAttachmentLimits(
  keys: readonly InstanceConfigEntry[],
): SavedValue<AttachmentLimitsForm> | undefined {
  const quotaFiles = readNumber(keys, InstanceConfigKeys.ATTACHMENT_FILES);
  const quotaMb = readNumber(keys, InstanceConfigKeys.ATTACHMENT_MEGABYTES);
  const quotaWindowMinutes = readNumber(
    keys,
    InstanceConfigKeys.ATTACHMENT_WINDOW,
  );
  const mediaMaxMb = readNumber(keys, InstanceConfigKeys.MEDIA_MAX_MEGABYTES);
  if (
    quotaFiles === undefined ||
    quotaMb === undefined ||
    quotaWindowMinutes === undefined ||
    mediaMaxMb === undefined
  ) {
    return undefined;
  }
  return { value: { quotaFiles, quotaMb, quotaWindowMinutes, mediaMaxMb } };
}

/** The config read's four keys with `limits` written in. */
export function writeAttachmentLimits(
  keys: readonly InstanceConfigEntry[],
  limits: AttachmentLimitsForm,
): readonly InstanceConfigEntry[] {
  return keys.map((entry) => {
    const field = ATTACHMENT_LIMIT_FIELDS.find(
      ({ configKey }) => configKey === entry.key,
    );
    return field === undefined
      ? entry
      : withEntryValue(entry, {
          type: ConfigValueTypes.SCALAR,
          scalar: limits[field.field],
        });
  });
}

export function isSameAttachmentLimits(
  one: AttachmentLimitsForm,
  other: AttachmentLimitsForm,
): boolean {
  return ATTACHMENT_LIMIT_FIELDS.every(
    ({ field }) => one[field] === other[field],
  );
}

/** The four limits in words, for the lines that name a change. */
export function describeAttachmentLimits(
  t: TFunction,
  limits: AttachmentLimitsForm,
): string {
  return t("instance.attachments.describe", {
    files: limits.quotaFiles,
    megabytes: limits.quotaMb,
    minutes: limits.quotaWindowMinutes,
    media: limits.mediaMaxMb,
  });
}
