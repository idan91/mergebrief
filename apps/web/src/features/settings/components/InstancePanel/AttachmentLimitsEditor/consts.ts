import { ApiErrorCodes } from "contract";
import { InstanceConfigKeys } from "types";

import type { ValueSaveCopy } from "../value-save/types";
import type { AttachmentLimitFieldSpec } from "./types";

/** The four fields in the order the form lays them out: the upload budget, its window, then the media cap. */
export const ATTACHMENT_LIMIT_FIELDS: readonly AttachmentLimitFieldSpec[] = [
  {
    field: "quotaFiles",
    configKey: InstanceConfigKeys.ATTACHMENT_FILES,
    labelKey: "instance.attachments.files.label",
    unitKey: "instance.attachments.files.unit",
  },
  {
    field: "quotaMb",
    configKey: InstanceConfigKeys.ATTACHMENT_MEGABYTES,
    labelKey: "instance.attachments.megabytes.label",
    unitKey: "instance.attachments.megabytes.unit",
  },
  {
    field: "quotaWindowMinutes",
    configKey: InstanceConfigKeys.ATTACHMENT_WINDOW,
    labelKey: "instance.attachments.window.label",
    unitKey: "instance.attachments.window.unit",
  },
  {
    field: "mediaMaxMb",
    configKey: InstanceConfigKeys.MEDIA_MAX_MEGABYTES,
    labelKey: "instance.attachments.media.label",
    unitKey: "instance.attachments.media.unit",
  },
];

const ATTACHMENT_LIMITS_INVALID = {
  key: "pulls.briefError.attachment-limits-invalid",
} as const;

export const ATTACHMENT_LIMITS_COPY: ValueSaveCopy = {
  invalid: ATTACHMENT_LIMITS_INVALID,
  refusals: {
    [ApiErrorCodes.ATTACHMENT_LIMITS_INVALID]: ATTACHMENT_LIMITS_INVALID,
  },
};
