// The attachment limits as an Operator saves them: what one reviewer may
// upload per window and the largest media file the api streams, as one form.
// A revision is a decimal string, as on the other Instance settings.
import { ATTACHMENT_MAX_BYTES } from "./attachments/consts";
import type { SettingSaveBody, SettingSavedResponse } from "./setting-values";

const BYTES_PER_MEGABYTE = 1024 * 1024;

/** The rule each limit keeps, for the page to mirror: a positive whole number, and a window's megabytes at least one file's. */
export const AttachmentLimitBounds = {
  MIN_VALUE: 1,
  MIN_QUOTA_MB: Math.ceil(ATTACHMENT_MAX_BYTES / BYTES_PER_MEGABYTE),
} as const;

/** The four limits in the config file's `attachments` units. */
export interface AttachmentLimitsForm {
  /** Files one reviewer may attach per window. */
  readonly quotaFiles: number;
  /** Megabytes one reviewer may attach per window. */
  readonly quotaMb: number;
  /** The window's length in minutes. */
  readonly quotaWindowMinutes: number;
  /** The largest video or image, in megabytes, a media read streams. */
  readonly mediaMaxMb: number;
}

/** `set-attachment-limits`: all four limits, every time. */
export type SetAttachmentLimitsBody = SettingSaveBody<AttachmentLimitsForm>;

export type AttachmentLimitsSavedResponse =
  SettingSavedResponse<AttachmentLimitsForm>;
