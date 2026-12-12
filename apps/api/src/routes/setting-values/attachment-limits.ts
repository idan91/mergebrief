// The four attachment limits, saved as one form at one revision. A limit
// only bounds what one reviewer uploads and how large a file a read
// streams, so no value of it asks for the passphrase.
import { ApiErrorCodes, type AttachmentLimitsSavedResponse } from "contract";
import type { Handler } from "hono";
import { SettingChangeKinds } from "persistence";
import { HttpStatuses } from "types/http";
import { SaveEffects } from "types/instance-settings";
import type { AuthzEnv } from "../../access/types";
import { saveSettingsForRequest } from "../../instance-settings";
import {
  attachmentLimitsFormSchema,
  listAttachmentLimitRows,
} from "../../instance-settings/attachment-limits";
import { BadRequest } from "../../shared-errors/api-error";
import { NO_STORE } from "./consts";
import { chooseStaleCheckRevision } from "./logic/save-effect";
import { readBody, readCurrentReading } from "./save-value";
import type { RouteContext } from "./types";

/** What the audit row names as the setting saved: the whole form, with no value, since it holds four. */
const AUDIT_SETTING = "attachments";

export function createSaveAttachmentLimitsHandler(
  route: RouteContext,
): Handler<AuthzEnv> {
  return async (c) => {
    const body = await readBody(c);
    const form = attachmentLimitsFormSchema.safeParse(body.value);
    if (!form.success) {
      throw new BadRequest(ApiErrorCodes.ATTACHMENT_LIMITS_INVALID);
    }
    const current = await readCurrentReading(route.store);
    const saved = await saveSettingsForRequest(c, route.saveDeps, {
      changes: listAttachmentLimitRows(form.data).map(([key, value]) => ({
        kind: SettingChangeKinds.SET_VALUE,
        key,
        value,
      })),
      readRevision: chooseStaleCheckRevision(
        body.readRevision,
        current.revision,
      ),
      effect: SaveEffects.NEITHER,
      setting: AUDIT_SETTING,
    });
    const response: AttachmentLimitsSavedResponse = {
      revision: String(saved.revision),
      value: form.data,
    };
    return c.json(response, HttpStatuses.OK, NO_STORE);
  };
}
