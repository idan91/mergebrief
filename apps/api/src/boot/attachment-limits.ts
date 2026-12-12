import { AttachmentLimitBounds } from "contract";
import type { LoadedInstancePolicy } from "generators/instance-policy";
import type { Result } from "types/utils";
import { ConfigErrorCodes, type ConfigError } from "../config";

// A window smaller than one file would refuse that file in every window.
const UPLOAD_QUOTA_MB_TOO_SMALL = `attachments.quotaMb: must be at least ${AttachmentLimitBounds.MIN_QUOTA_MB}, the megabyte limit of one file`;

/**
 * The floor the file's `attachments` block keeps beyond its schema. The
 * block is read once more, by the first boot's copy into Instance settings,
 * so a block the save would refuse never reaches the settings.
 */
export function checkAttachmentsBlock(
  settings: LoadedInstancePolicy["attachments"],
): Result<void, ConfigError> {
  const tooSmall =
    settings.quotaMb !== undefined &&
    settings.quotaMb < AttachmentLimitBounds.MIN_QUOTA_MB;
  if (tooSmall) {
    return {
      ok: false,
      error: {
        code: ConfigErrorCodes.INVALID,
        issues: [UPLOAD_QUOTA_MB_TOO_SMALL],
      },
    };
  }
  return { ok: true, value: undefined };
}
