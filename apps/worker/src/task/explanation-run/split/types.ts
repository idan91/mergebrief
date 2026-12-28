import type { ExplanationPackets } from "brief-core/explanation-packet";
import type { sendExplanationAttempt } from "generators/explanation";
import type { ExplanationInputs } from "persistence";
import type { ExplanationAnswer } from "types/explanation";
import type { Result, ValueOf } from "types/utils";
import type { OutputSecret } from "../../generate/logic/output-secret";
import type { ExplanationRunFailure, ExplanationSend } from "../types";

type Attempt = Parameters<typeof sendExplanationAttempt>[0];

export interface ExplanationSplitRun extends Omit<
  ExplanationPackets,
  "isSplit"
> {
  readonly id: string;
  readonly runId: string;
  readonly inputs: ExplanationInputs;
  /** Every call is this one with its own packet and time. */
  readonly request: Attempt;
  readonly send: ExplanationSend;
  readonly secrets: readonly OutputSecret[];
  /** When the whole explanation must be done, in epoch milliseconds. */
  readonly deadline: number;
}

export const ExplanationRetryClaims = {
  CLAIMED: "claimed",
  /** No time or no run is left for it, or the pull request moved on. */
  SKIPPED: "skipped",
  /** The repository may no longer be read, so no call at all may go out. */
  DENIED: "denied",
} as const;
export type ExplanationRetryClaim = ValueOf<typeof ExplanationRetryClaims>;

/** What every call of one explanation in parts shares. */
export interface ExplanationSplitCalls extends Pick<
  ExplanationSplitRun,
  "id" | "runId" | "inputs" | "request" | "secrets"
> {
  /** Sends one packet, which has until `until` to answer, and counts its usage. With too little time left it sends nothing, and gives back the run a retry was counted for. */
  ask(
    packet: string,
    until: number,
    isRetry: boolean,
  ): ReturnType<ExplanationSend>;
  /** Gives back the run counted for a retry that was not sent. Nothing waits for it, and when it fails the run stays counted. */
  readonly releaseRetry: () => void;
  /** Nothing unless the repository may still be read. A check that fails or takes too long is made once more, and then counts as a no. */
  readonly readAccess: () => Promise<{ readonly current: boolean } | undefined>;
  /** Ends with every access check that is under way. False once one found the access gone. */
  readonly waitForAccess: () => Promise<boolean>;
  /** What the work gives, or nothing once `until` has passed, the time is up or the run is stopped. */
  readonly settleInTime: <Value>(
    work: Promise<Value>,
    until?: number,
  ) => Promise<Value | undefined>;
  /** Whether a call that has until `until` may still start. */
  readonly hasTime: (until: number) => boolean;
  /** Ends every call still out. */
  stop(): void;
  /** The least time a call is worth starting with. */
  readonly minCallMs: number;
}

export interface ExplanationCallFailure {
  readonly outcome: ExplanationRunFailure;
  /** No other call may go out: a secret came back, access is gone or the run was stopped. */
  readonly final: boolean;
}

export type ExplanationCallResult = Result<
  ExplanationAnswer,
  ExplanationCallFailure
>;
