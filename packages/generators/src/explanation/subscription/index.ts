import type { ExplanationRoute } from "../body";
import { Providers } from "types/generator-config";
import {
  CURSOR_CLI_ENV,
  CURSOR_CWD_FILES,
  resolveCursorTimeouts,
} from "../../adapters/cursor";
import { buildCodexConfigArgs, CODEX_CLI_ENV } from "../../adapters/codex";
import { CLAUDE_CLI_ENV } from "../../adapters/claudeCode";
import { readClaudeOutputCeiling } from "../../adapters/utils";
import {
  CODEX_DEFAULT_MODEL_TOKEN,
  CURSOR_DEFAULT_MODEL_TOKEN,
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  DEFAULT_CURSOR_COMMAND,
  type GeneratorConfig,
} from "../../config/generator-config";
import { GeneratorError, GeneratorErrorKinds } from "../../contract/errors";
import {
  type HarnessRunArgs,
  resolveHarnessTimeouts,
  runHarnessProcess,
} from "../../harness/run";
import {
  type HarnessWorkDir,
  createHarnessWorkDir,
  removeHarnessWorkDir,
} from "../../harness/work-dir";
import {
  ExplanationDispatches,
  ExplanationFailureReasons,
  type ExplanationAttempt,
  type ExplanationAttemptResult,
} from "../types";
import { failAttempt } from "../utils";
import { evaluateSubscriptionRun } from "./response";
import { SubscriptionAttemptSchema } from "./schemas";

export { verifyExplanationSubscription } from "./preflight";

const GRACE_DIVISOR = 10;
interface SubscriptionOptions {
  config: GeneratorConfig;
  env: Record<string, string | undefined>;
  isOutputSafe: (text: string) => boolean;
}

export async function sendExplanationSubscription(
  request: ExplanationAttempt,
  options: SubscriptionOptions,
): Promise<ExplanationAttemptResult> {
  const parsed = SubscriptionAttemptSchema.safeParse(request);
  if (!parsed.success) {
    return failAttempt(
      ExplanationFailureReasons.INVALID_REQUEST,
      ExplanationDispatches.NOT_SENT,
    );
  }

  const { config, env, isOutputSafe } = options;
  const { route } = parsed.data;
  const available =
    typeof isOutputSafe === "function" && config.provider === route.provider;
  if (!available) {
    return failAttempt(
      ExplanationFailureReasons.UNAVAILABLE,
      ExplanationDispatches.NOT_SENT,
    );
  }

  if (request.signal?.aborted) {
    return failAttempt(
      ExplanationFailureReasons.CANCELLED,
      ExplanationDispatches.NOT_SENT,
    );
  }

  const cursor = route.provider === Providers.CURSOR;
  let workDir: HarnessWorkDir | undefined;
  try {
    workDir = createHarnessWorkDir(
      "explanation-",
      cursor ? CURSOR_CWD_FILES : undefined,
    );
    const timeouts = cursor
      ? resolveCursorTimeouts(config.timeouts)
      : resolveHarnessTimeouts(config.timeouts);
    // Reserve at most a tenth of the quote for escalating an ignored interrupt.
    timeouts.killGraceMs = Math.min(
      timeouts.killGraceMs,
      Math.floor(request.timeoutMs / GRACE_DIVISOR),
    );
    timeouts.hardMs = Math.min(
      timeouts.hardMs,
      request.timeoutMs - timeouts.killGraceMs,
    );
    const args: HarnessRunArgs = {
      ...buildInvocation(route, config.command, request.maxOutputTokens, env),
      stdin: request.packet,
      cwd: workDir.cwd,
      env,
      timeouts,
    };
    if (request.signal) {
      args.signal = request.signal;
    }
    const run = await runHarnessProcess(args);
    return evaluateSubscriptionRun(run, route.provider, request, isOutputSafe);
  } catch (error) {
    if (request.signal?.aborted) {
      return failAttempt(
        ExplanationFailureReasons.CANCELLED,
        ExplanationDispatches.UNCERTAIN,
      );
    }
    const missing =
      error instanceof GeneratorError &&
      error.kind === GeneratorErrorKinds.CLI_MISSING;
    if (!workDir || missing) {
      return failAttempt(
        ExplanationFailureReasons.UNAVAILABLE,
        ExplanationDispatches.NOT_SENT,
      );
    }
    return failAttempt(
      ExplanationFailureReasons.TRANSPORT,
      ExplanationDispatches.UNCERTAIN,
    );
  } finally {
    if (workDir) {
      removeHarnessWorkDir(workDir);
    }
  }
}

function buildInvocation(
  route: ExplanationRoute,
  command: string | undefined,
  maxOutputTokens: number,
  env: SubscriptionOptions["env"],
) {
  if (route.provider === Providers.CODEX) {
    return {
      command: command ?? DEFAULT_CODEX_COMMAND,
      cliEnv: CODEX_CLI_ENV,
      argv: [
        "exec",
        "--json",
        "--skip-git-repo-check",
        "--ephemeral",
        "--ignore-user-config",
        "--ignore-rules",
        ...buildCodexConfigArgs(env),
        "-c",
        `model_reasoning_effort=${route.effort}`,
        ...(route.model === CODEX_DEFAULT_MODEL_TOKEN
          ? []
          : ["--model", route.model]),
      ],
    };
  }
  if (route.provider === Providers.CURSOR) {
    return {
      command: command ?? DEFAULT_CURSOR_COMMAND,
      cliEnv: CURSOR_CLI_ENV,
      argv: [
        "-p",
        "--output-format",
        "stream-json",
        "--mode",
        "plan",
        "--trust",
        ...(route.model === CURSOR_DEFAULT_MODEL_TOKEN
          ? []
          : ["--model", route.model]),
      ],
    };
  }
  const cap = Math.min(maxOutputTokens, readClaudeOutputCeiling(route.model));
  return {
    command: command ?? DEFAULT_CLAUDE_COMMAND,
    cliEnv: CLAUDE_CLI_ENV,
    argv: [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--no-session-persistence",
      "--setting-sources",
      "",
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--tools",
      "",
      "--max-turns",
      "1",
      "--model",
      route.model,
      "--effort",
      route.effort,
    ],
    requestEnv: { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(cap) },
  };
}
