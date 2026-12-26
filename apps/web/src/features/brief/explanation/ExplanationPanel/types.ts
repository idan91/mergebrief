import type { ValueOf } from "types/utils";
import type { ExplanationAttempt } from "../types";

export const RunPhases = {
  IDLE: "idle",
  RUNNING: "running",
  FAILED: "failed",
} as const;

export const RunStages = {
  PREPARING: "preparing",
  WAITING: "waiting",
  WRITING: "writing",
  CHECKING: "checking",
  OPENING: "opening",
} as const;
export type RunStage = ValueOf<typeof RunStages>;

/** What a reader is told, one per sentence: many server codes share each. */
export const RunFailures = {
  ANSWER: "answer",
  CHANGED: "changed",
  EXPIRED: "expired",
  TIMEOUT: "timeout",
  PROVIDER: "provider",
  LIMIT: "limit",
  TOO_LARGE: "tooLarge",
  NO_CODE: "noCode",
  SETUP: "setup",
  CUSTOM_ADDRESS: "customAddress",
  DISABLED: "disabled",
  SETTINGS: "settings",
  DENIED: "denied",
  UNAVAILABLE: "unavailable",
  UNCONFIRMED: "unconfirmed",
  LOST: "lost",
  OTHER: "other",
} as const;
export type RunFailure = ValueOf<typeof RunFailures>;

export type Run =
  | { readonly phase: typeof RunPhases.IDLE }
  | {
      readonly phase: typeof RunPhases.RUNNING;
      readonly stage: RunStage;
      readonly elapsedMs?: number | undefined;
    }
  | {
      readonly phase: typeof RunPhases.FAILED;
      readonly failure: RunFailure;
    };

export interface RunReading {
  /** The click is still on its way to the server. */
  readonly starting: boolean;
  readonly refusal: string | undefined;
  readonly startError: unknown;
  readonly attempt: ExplanationAttempt | undefined;
  readonly statusError: unknown;
  /** The finished run's explanation was looked for and is not there. */
  readonly missing: boolean;
  /** Why the finished run's explanation could not be read. */
  readonly openError: unknown;
  /** An explanation is saved, for code or settings that have since changed. */
  readonly outdated: boolean;
  /** The settings no longer let this repository have explanations. */
  readonly turnedOff: boolean;
  /** The run is out of reach and the settings that may say why are being read again. */
  readonly checking: boolean;
}
