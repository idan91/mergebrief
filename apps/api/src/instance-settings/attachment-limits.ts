// The attachment limits as Instance settings: four values, one row each,
// saved together as one form. Only the api reads them: the upload quota and
// the largest media file a read streams, both read again on each request.
import { AttachmentLimitBounds, type AttachmentLimitsForm } from "contract";
import type { LoadedInstancePolicy } from "generators/instance-policy";
import type { SettingValue } from "persistence";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import { z } from "zod/v4";
import {
  BYTES_PER_MB,
  DEFAULT_MEDIA_MAX_MB,
  DEFAULT_UPLOAD_QUOTA_FILES,
  DEFAULT_UPLOAD_QUOTA_MB,
  DEFAULT_UPLOAD_QUOTA_WINDOW_MINUTES,
  MS_PER_MINUTE,
} from "../routes/repos/pr/attachments/consts";
import type { AttachmentLimitsInEffect } from "../routes/repos/pr/attachments/types";

export interface StoredAttachmentLimitsReading {
  readonly limits: AttachmentLimitsForm;
  /** Keys whose stored value did not parse and read as the default, for the reader to log; never a value. */
  readonly unreadableKeys: readonly InstanceConfigKey[];
}

const limitSchema = z.number().int().min(AttachmentLimitBounds.MIN_VALUE);

/** The form a save carries: every limit a positive whole number, and a window's megabytes at least one file's. */
export const attachmentLimitsFormSchema = z.strictObject({
  quotaFiles: limitSchema,
  quotaMb: z.number().int().min(AttachmentLimitBounds.MIN_QUOTA_MB),
  quotaWindowMinutes: limitSchema,
  mediaMaxMb: limitSchema,
});

/** Each field's row, its rule and the default a missing or broken row reads as. */
const LIMIT_ROWS = [
  {
    field: "quotaFiles",
    key: InstanceConfigKeys.ATTACHMENT_FILES,
    fallback: DEFAULT_UPLOAD_QUOTA_FILES,
  },
  {
    field: "quotaMb",
    key: InstanceConfigKeys.ATTACHMENT_MEGABYTES,
    fallback: DEFAULT_UPLOAD_QUOTA_MB,
  },
  {
    field: "quotaWindowMinutes",
    key: InstanceConfigKeys.ATTACHMENT_WINDOW,
    fallback: DEFAULT_UPLOAD_QUOTA_WINDOW_MINUTES,
  },
  {
    field: "mediaMaxMb",
    key: InstanceConfigKeys.MEDIA_MAX_MEGABYTES,
    fallback: DEFAULT_MEDIA_MAX_MB,
  },
] as const satisfies readonly {
  readonly field: keyof AttachmentLimitsForm;
  readonly key: InstanceConfigKey;
  readonly fallback: number;
}[];

/**
 * The four limits from one settings reading. No row reads as the default; a
 * stored value the save's rule refuses reads as the default too and names
 * its key.
 */
export function readStoredAttachmentLimits(
  settings: ReadonlyMap<string, unknown>,
): StoredAttachmentLimitsReading {
  const limits: Record<keyof AttachmentLimitsForm, number> = {
    quotaFiles: DEFAULT_UPLOAD_QUOTA_FILES,
    quotaMb: DEFAULT_UPLOAD_QUOTA_MB,
    quotaWindowMinutes: DEFAULT_UPLOAD_QUOTA_WINDOW_MINUTES,
    mediaMaxMb: DEFAULT_MEDIA_MAX_MB,
  };
  const unreadableKeys: InstanceConfigKey[] = [];
  for (const row of LIMIT_ROWS) {
    if (!settings.has(row.key)) {
      continue;
    }
    const parsed = attachmentLimitsFormSchema.shape[row.field].safeParse(
      settings.get(row.key),
    );
    if (parsed.success) {
      limits[row.field] = parsed.data;
    } else {
      unreadableKeys.push(row.key);
    }
  }
  return { limits, unreadableKeys };
}

/** One row per limit, keyed for the store, from a form the save checked. */
export function listAttachmentLimitRows(
  form: AttachmentLimitsForm,
): readonly (readonly [key: InstanceConfigKey, value: SettingValue])[] {
  return LIMIT_ROWS.map((row) => [row.key, form[row.field]] as const);
}

/** The first-boot copy of the file's `attachments` block, each key it leaves out at its default. */
export function listAttachmentLimitSeeds(
  block: LoadedInstancePolicy["attachments"],
): readonly (readonly [key: InstanceConfigKey, value: SettingValue])[] {
  return listAttachmentLimitRows({
    quotaFiles: block.quotaFiles ?? DEFAULT_UPLOAD_QUOTA_FILES,
    quotaMb: block.quotaMb ?? DEFAULT_UPLOAD_QUOTA_MB,
    quotaWindowMinutes:
      block.quotaWindowMinutes ?? DEFAULT_UPLOAD_QUOTA_WINDOW_MINUTES,
    mediaMaxMb: block.mediaMaxMb ?? DEFAULT_MEDIA_MAX_MB,
  });
}

/** The form in the units the routes count. */
export function toAttachmentLimitsInEffect(
  form: AttachmentLimitsForm,
): AttachmentLimitsInEffect {
  return {
    quota: {
      maxFiles: form.quotaFiles,
      maxBytes: form.quotaMb * BYTES_PER_MB,
      windowMs: form.quotaWindowMinutes * MS_PER_MINUTE,
    },
    mediaMaxBytes: form.mediaMaxMb * BYTES_PER_MB,
  };
}
