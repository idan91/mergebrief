import type { FailureDump } from "generators";
import type { sendCombinedSubscription } from "generators/combined-subscription";
import type { CombinedAnswer } from "types/combined";
import type { AnswerFailure } from "brief-core/combined-answer";
import type { CombinedSource } from "brief-core/combined-evidence";
import type {
  sendCombinedAttempt,
  CombinedDispatches,
  CombinedUsage,
} from "generators/combined";
import type { OutputSecret } from "../generate/logic/output-secret";
import type { Result, ValueOf } from "types/utils";
import type { CombinedPacket } from "brief-core/combined-packet";
import type { CombinedInputs } from "persistence";

export interface CombinedExplanationDeps {
  /** Only the authorised waiting attempt. Replays never resume a dispatch. */
  readQueued(id: string): Promise<CombinedInputs | undefined>;
  /** Rebuild under the initiating grant with fresh sources, policy and quoteCombined. */
  reprepare(id: string): Promise<Result<PreparedCombinedExplanation, unknown>>;
  /** Recheck initiating grant, every pinned source version and revision freshness. */
  checkAccess(
    id: string,
    inputs: CombinedInputs,
  ): Promise<Result<{ readonly current: boolean }, unknown>>;
  /** Commit the waiting transition and locked quote/reservation together. Refusal never authorises a send. */
  dispatch(
    id: string,
    inputs: CombinedInputs,
    packet: string,
  ): Promise<Result<{ readonly runId: string }, unknown>>;
  /** Count one more started run for a second call. False at the daily cap, or once the settings changed. */
  claimRetry(id: string, runId: string): Promise<boolean>;
  validating(id: string, runId: string): Promise<boolean>;
  openSubscription?(): Promise<
    | (Omit<Parameters<typeof sendCombinedSubscription>[1], "isOutputSafe"> & {
        secrets: readonly OutputSecret[];
      })
    | undefined
  >;
  openConnection(
    id: string,
    connectionId: string,
  ): Promise<Result<CombinedConnection, unknown>>;
  /** Single attempt only, with no transport retries. */
  readonly fetch: typeof fetch;
  readonly providerRouting?: Readonly<Record<string, unknown>> | undefined;
  /** Read with the original grant, enforcing the byte ceiling and signal before buffering. */
  readFile(
    id: string,
    file: CombinedFile,
  ): Promise<Result<string | undefined, unknown>>;
  readonly signal?: AbortSignal | undefined;
  /** Fence by run and original revision. Recheck access on write. Never promote historical results.
   * Keep uncertain reservations until reconciled. Absent usage is unknown. */
  settle(id: string, runId: string, outcome: CombinedSettlement): Promise<void>;
  /** Best effort and synchronous. The reply holds no secret the caller was given. */
  keepRejected(id: string, reply: Pick<FailureDump, "raw" | "error">): void;
  /** Conditionally stop a waiting attempt only. */
  stop(id: string, reason: CombinedStop): Promise<void>;
}

interface PreparedCombinedExplanation {
  readonly inputs: CombinedInputs;
  readonly packet: CombinedPacket;
}

export const CombinedStops = {
  SUPERSEDED: "superseded",
  UNAVAILABLE: "unavailable",
} as const;
export type CombinedStop = ValueOf<typeof CombinedStops>;

type Transport = Parameters<typeof sendCombinedAttempt>[1];
type CombinedConnection = Transport["connection"] & {
  readonly id: string;
  readonly secrets: readonly OutputSecret[];
};

type Attempt = Awaited<ReturnType<typeof sendCombinedAttempt>>;
type Failure = Extract<Attempt, { ok: false }>["error"];
interface CombinedFile extends Pick<CombinedSource, "ref" | "path"> {
  readonly maxBytes: number;
  readonly signal: AbortSignal;
}

interface Completion {
  readonly dispatch: typeof CombinedDispatches.TERMINAL;
  readonly usage?: CombinedUsage;
  readonly historical: boolean;
  readonly answer: CombinedAnswer;
}

export type CombinedSettlement =
  | Failure
  | Completion
  | {
      readonly dispatch: typeof CombinedDispatches.TERMINAL;
      readonly usage?: CombinedUsage;
      readonly reason: AnswerFailure;
    };
