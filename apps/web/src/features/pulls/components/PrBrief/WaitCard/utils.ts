import type { GenerationPartsView } from "contract";
import type { TFunction } from "i18next";
import type { Mutable } from "types/utils";

import { formatDate } from "@web/i18n/locale";
import type { Span } from "../../../utils/briefRouteState";
import { readSpentHeadRerunNoteKey, type RerunNoteInput } from "../failed-head";
import { describePartsProgress } from "../waiting-head";

export interface WaitDetailInput {
  readonly span: Span | undefined;
  readonly stalled: boolean;
  readonly rerun: RerunNoteInput;
}

/**
 * A stalled head promises no brief, so its detail names none coming and how
 * it runs again. A wait with a known span has no detail: the diff under the
 * status says what there is to read.
 */
export function selectWaitDetail(
  t: TFunction,
  input: WaitDetailInput,
): string | undefined {
  if (input.stalled) {
    const rerunNote = t(readSpentHeadRerunNoteKey(input.rerun));
    return `${t("pulls.wait.stalledDetail")} ${rerunNote}`;
  }
  if (input.span === undefined) {
    return t("pulls.wait.diffPending");
  }
  return undefined;
}

export interface WaitProgressInput {
  readonly status: "pending" | "running";
  readonly parts: GenerationPartsView | undefined;
  readonly startedAt: string | undefined;
  readonly locale: string;
}

const CLOCK_FORMAT: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
};

export interface WaitProgress {
  /** The parts a multi-call run has finished, or planned before any landed. */
  readonly parts: string | undefined;
  /** When the run started. */
  readonly started: string | undefined;
}

const NO_PROGRESS: WaitProgress = { parts: undefined, started: undefined };

/** The two quiet lines under a running wait. A pending wait has neither. */
export function selectWaitProgress(
  t: TFunction,
  input: WaitProgressInput,
): WaitProgress {
  if (input.status !== "running") {
    return NO_PROGRESS;
  }
  const progress: Mutable<WaitProgress> = { ...NO_PROGRESS };
  if (input.parts !== undefined) {
    progress.parts = describePartsProgress(t, input.parts);
  }
  if (input.startedAt !== undefined) {
    const time = formatDate(input.startedAt, input.locale, CLOCK_FORMAT);
    progress.started = t("pulls.wait.startedAt", { time });
  }
  return progress;
}
