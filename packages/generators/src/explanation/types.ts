import type { ExplanationRoute } from "./body";
import type { Result, ValueOf } from "types/utils";
import type { TokenUsage } from "../contract/generator";

export interface ExplanationAttempt {
  readonly route?: ExplanationRoute;
  readonly packet: string;
  /** The most input a request may hold, not what this one was estimated at. */
  readonly maxInputTokens: number;
  /** Reasoning and evidence share this allowance. */
  readonly maxOutputTokens: number;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

export interface ExplanationTransport {
  readonly connection: {
    readonly verified: boolean;
    readonly host: string;
    readonly apiKey: string;
  };
  readonly fetch: typeof fetch;
  readonly isOutputSafe: (text: string) => boolean;
}

export type ExplanationUsage = Pick<
  TokenUsage,
  "inputTokens" | "outputTokens" | "reasoningTokens"
>;

export interface ExplanationAnswer {
  readonly text: string;
  readonly usage?: ExplanationUsage;
}

export const ExplanationInputChecks = {
  FITS: "fits",
  TOO_LARGE: "too-large",
  /** The provider gave no usable count, or the request could not be counted. */
  UNCOUNTED: "uncounted",
} as const;
export type ExplanationInputCheck = ValueOf<typeof ExplanationInputChecks>;

export const ExplanationDispatches = {
  NOT_SENT: "not-sent",
  UNCERTAIN: "uncertain",
  TERMINAL: "terminal",
} as const;
export type ExplanationDispatch = ValueOf<typeof ExplanationDispatches>;

export const ExplanationFailureReasons = {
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
export type ExplanationFailureReason = ValueOf<
  typeof ExplanationFailureReasons
>;

export interface ExplanationFailure {
  readonly reason: ExplanationFailureReason;
  readonly dispatch: ExplanationDispatch;
  readonly usage?: ExplanationUsage;
}

export type ExplanationAttemptResult = Result<
  ExplanationAnswer,
  ExplanationFailure
>;
