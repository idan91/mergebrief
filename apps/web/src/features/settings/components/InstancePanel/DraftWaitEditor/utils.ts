import type { DraftDebounceSavedResponse } from "contract";
import type { TFunction } from "i18next";

import { PLAIN_DECIMAL } from "../knob-save/consts";
import type { ParsedDraft, ValueReading } from "../value-save/types";

/** The draft wait in seconds; absent when a draft's push waits no extra time. */
export type DraftWait = number | undefined;

/** The wait the field would save: no wait when empty, else a number of seconds above 0, as the server's own rule has it. */
export function parseWaitDraft(draft: string): ParsedDraft<DraftWait> {
  const text = draft.trim();
  if (text === "") {
    return { ok: true, value: undefined };
  }
  const seconds = PLAIN_DECIMAL.test(text) ? Number(text) : Number.NaN;
  const valid = Number.isFinite(seconds) && seconds > 0;
  return valid ? { ok: true, value: seconds } : { ok: false };
}

/** A save's answer as the row holds it: the wire's `null` is no wait. */
export function toWaitReading(
  answer: DraftDebounceSavedResponse,
): ValueReading<DraftWait> {
  return { revision: answer.revision, value: answer.value ?? undefined };
}

export function describeWait(t: TFunction, wait: DraftWait): string {
  return wait === undefined
    ? t("instance.draftWait.noWait")
    : t("instance.draftWait.seconds", { count: wait });
}
