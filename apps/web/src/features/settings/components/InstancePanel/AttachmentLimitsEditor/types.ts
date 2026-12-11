import type { AttachmentLimitsForm } from "contract";
import type { TranslationKey } from "i18n";
import type { InstanceConfigKey } from "types";

/** One of the four limits, named as the save's body names it. */
export type AttachmentLimitField = keyof AttachmentLimitsForm;

/** What the four fields hold, as typed. */
export type AttachmentLimitsDraft = Readonly<
  Record<AttachmentLimitField, string>
>;

/** One field of the form: the limit it edits, the key the config read answers it under, and its words. */
export interface AttachmentLimitFieldSpec {
  readonly field: AttachmentLimitField;
  readonly configKey: InstanceConfigKey;
  readonly labelKey: TranslationKey;
  readonly unitKey: TranslationKey;
}
