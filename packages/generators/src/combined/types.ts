import type { CombinedRoute } from "./body";
import type { Result, ValueOf } from "types/utils";
import type { TokenUsage } from "../contract/generator";

export interface CombinedAttempt {
  readonly route?: CombinedRoute;
  readonly packet: string;
  /** Trusted upper bound for the exact rendered input, including framing. */
  readonly inputTokens: number;
  /** Reasoning and evidence share this allowance. */
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

export interface CombinedTransport {
  readonly connection: {
    readonly verified: boolean;
    readonly host: string;
    readonly apiKey: string;
  };
  readonly fetch: typeof fetch;
  readonly isOutputSafe: (text: string) => boolean;
}

export type CombinedUsage = Pick<
  TokenUsage,
  "inputTokens" | "outputTokens" | "reasoningTokens"
>;

export interface CombinedAnswer {
  readonly text: string;
  readonly usage?: CombinedUsage;
}

export const CombinedDispatches = {
  NOT_SENT: "not-sent",
  UNCERTAIN: "uncertain",
  TERMINAL: "terminal",
} as const;
export type CombinedDispatch = ValueOf<typeof CombinedDispatches>;

export const CombinedFailureReasons = {
  INVALID_REQUEST: "invalid-request",
  UNAVAILABLE: "unavailable",
  CANCELLED: "cancelled",
  TIMEOUT: "timeout",
  TRANSPORT: "transport",
  HTTP: "http",
  RESPONSE_TOO_LARGE: "response-too-large",
  LIMIT_EXCEEDED: "limit-exceeded",
  OUTPUT_SECRET: "output-secret",
  INVALID_RESPONSE: "invalid-response",
} as const;
export type CombinedFailureReason = ValueOf<typeof CombinedFailureReasons>;

export interface CombinedFailure {
  readonly reason: CombinedFailureReason;
  readonly dispatch: CombinedDispatch;
  readonly usage?: CombinedUsage;
}

export type CombinedAttemptResult = Result<CombinedAnswer, CombinedFailure>;
