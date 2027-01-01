import type { FailureDump } from "generators";
import type { sendExplanationSubscription } from "generators/explanation-subscription";
import type { ExplanationAnswer } from "types/explanation";
import type { AnswerFailure } from "brief-core/explanation-answer";
import type { ExplanationSource } from "brief-core/explanation-evidence";
import type {
  sendExplanationAttempt,
  ExplanationDispatches,
  ExplanationUsage,
} from "generators/explanation";
import type { OutputSecret } from "../generate/logic/output-secret";
import type { Result, ValueOf } from "types/utils";
import type { ExplanationPackets } from "brief-core/explanation-packet";
import type { ExplanationInputs } from "persistence";

export interface ExplanationDeps {
  /** Only the authorised waiting attempt. Replays never resume a dispatch. */
  readQueued(id: string): Promise<ExplanationInputs | undefined>;
  /** Rebuild under the initiating grant with fresh sources, policy and quoteExplanation. */
  reprepare(id: string): Promise<Result<PreparedExplanation, unknown>>;
  /** Recheck initiating grant, every pinned source version and revision freshness. */
  checkAccess(
    id: string,
    inputs: ExplanationInputs,
  ): Promise<Result<{ readonly current: boolean }, unknown>>;
  /** Commit the waiting transition and locked quote/reservation together. Refusal never authorises a send. */
  dispatch(
    id: string,
    inputs: ExplanationInputs,
    packets: readonly string[],
  ): Promise<Result<{ readonly runId: string }, unknown>>;
  /** Count one more started run for a second call. False at the daily cap, once the settings changed or when it is no longer wanted. */
  claimRetry(
    id: string,
    runId: string,
    retry: ExplanationRetry,
  ): Promise<boolean>;
  /** Give back the run counted for a second call that was never sent. */
  releaseRetry(id: string, runId: string): Promise<void>;
  /** How many parts of one explanation may be asked about at once. */
  readConcurrency(): Promise<number>;
  validating(id: string, runId: string): Promise<boolean>;
  openSubscription?(): Promise<
    | (Omit<
        Parameters<typeof sendExplanationSubscription>[1],
        "isOutputSafe"
      > & {
        secrets: readonly OutputSecret[];
      })
    | undefined
  >;
  openConnection(
    id: string,
    connectionId: string,
  ): Promise<Result<ExplanationConnection, unknown>>;
  /** Single attempt only, with no transport retries. */
  readonly fetch: typeof fetch;
  readonly gate?: Transport["gate"];
  readonly providerRouting?: Readonly<Record<string, unknown>> | undefined;
  /** Read with the original grant, enforcing the byte ceiling and signal before buffering. */
  readFile(
    id: string,
    file: ExplanationFile,
  ): Promise<Result<string | undefined, unknown>>;
  readonly signal?: AbortSignal | undefined;
  /** When the run around this one stops it, in epoch milliseconds. */
  readonly deadline?: number | undefined;
  /** Fence by run and original revision. Recheck access on write. Never promote historical results.
   * Keep uncertain reservations until reconciled. Absent usage is unknown. */
  settle(
    id: string,
    runId: string,
    outcome: ExplanationSettlement,
  ): Promise<void>;
  /** Best effort and synchronous. The reply holds no secret the caller was given. */
  keepRejected(id: string, reply: Pick<FailureDump, "raw" | "error">): void;
  /** Logs an error the attempt goes on or ends without, which nothing it stores names. */
  reportError(id: string, step: ExplanationStep, error: unknown): void;
  /** Conditionally stop a waiting attempt only. */
  stop(id: string, reason: ExplanationStop): Promise<void>;
}

interface PreparedExplanation extends ExplanationPackets {
  readonly inputs: ExplanationInputs;
}

/** What an attempt was doing when an error was thrown. */
export const ExplanationSteps = {
  PREPARE: "prepare",
  ACCESS: "access-check",
  ANSWER: "answer",
  /** Deciding on a second call, and counting its run. */
  RETRY: "second-call",
  /** Giving back a run counted for a second call that was never sent. */
  RELEASE: "release-run",
} as const;
export type ExplanationStep = ValueOf<typeof ExplanationSteps>;

/** What a second call asks for. */
export const ExplanationRetryCauses = {
  TITLE: "title",
  PART: "part",
  JOIN: "join",
} as const;
export type ExplanationRetryCause = ValueOf<typeof ExplanationRetryCauses>;

export interface ExplanationRetry {
  readonly cause: ExplanationRetryCause;
  /** Asked again right before the run is counted, since the wait for the cap can outlast the time for the call. */
  readonly isWanted: () => boolean;
}

export const ExplanationStops = {
  SUPERSEDED: "superseded",
  UNAVAILABLE: "unavailable",
} as const;
export type ExplanationStop = ValueOf<typeof ExplanationStops>;

export type ExplanationSend = (
  request: Parameters<typeof sendExplanationAttempt>[0],
  canResend?: () => Promise<boolean>,
) => ReturnType<typeof sendExplanationAttempt>;

type Transport = Parameters<typeof sendExplanationAttempt>[1];
type ExplanationConnection = Transport["connection"] & {
  readonly id: string;
  readonly secrets: readonly OutputSecret[];
};

type Attempt = Awaited<ReturnType<typeof sendExplanationAttempt>>;
type Failure = Extract<Attempt, { ok: false }>["error"];
interface ExplanationFile extends Pick<ExplanationSource, "ref" | "path"> {
  readonly maxBytes: number;
  readonly signal: AbortSignal;
}

interface Completion {
  readonly dispatch: typeof ExplanationDispatches.TERMINAL;
  readonly usage?: ExplanationUsage;
  readonly historical: boolean;
  readonly answer: ExplanationAnswer;
  /** Parts nobody explained, when the pull request was read in parts. */
  readonly failedParts?: number;
}

export type ExplanationSettlement =
  | Failure
  | Completion
  | {
      readonly dispatch: typeof ExplanationDispatches.TERMINAL;
      readonly usage?: ExplanationUsage;
      readonly reason: AnswerFailure;
    };

export type ExplanationRunFailure = Exclude<
  ExplanationSettlement,
  { readonly answer: unknown }
>;
