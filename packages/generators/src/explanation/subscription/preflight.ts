import type { Logger } from "../../contract/generator";
import { Providers } from "types/generator-config";
import {
  CLAUDE_CLI_ENV,
  CLAUDE_PROBE,
  CLAUDE_VERSION_POLICY,
  interpretClaudeAuthStatus,
} from "../../adapters/claudeCode";
import {
  CODEX_CLI_ENV,
  CODEX_PROBE,
  CODEX_VERSION_POLICY,
  interpretCodexLoginStatus,
} from "../../adapters/codex";
import {
  CURSOR_CLI_ENV,
  CURSOR_CWD_FILES,
  CURSOR_PROBE,
  CURSOR_VERSION_POLICY,
  interpretCursorAbout,
} from "../../adapters/cursor";
import {
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  DEFAULT_CURSOR_COMMAND,
  type GeneratorConfig,
} from "../../config/generator-config";
import { RUNTIME_MARKER_VAR } from "../../config/instancePolicy";
import { COMPOSE_WORKER_RUNTIME } from "../../config/consts";
import { probeHarnessCli } from "../../harness/probe";
import { checkCliVersion } from "../../harness/version-floor";

function selectProbe(config: GeneratorConfig) {
  switch (config.provider) {
    case Providers.CLAUDE_CODE:
      return {
        ...CLAUDE_PROBE,
        command: config.command ?? DEFAULT_CLAUDE_COMMAND,
        cliEnv: CLAUDE_CLI_ENV,
        policy: CLAUDE_VERSION_POLICY,
        interpretAuthOutput: interpretClaudeAuthStatus,
      };
    case Providers.CODEX:
      return {
        ...CODEX_PROBE,
        command: config.command ?? DEFAULT_CODEX_COMMAND,
        cliEnv: CODEX_CLI_ENV,
        policy: CODEX_VERSION_POLICY,
        interpretAuthOutput: interpretCodexLoginStatus,
      };
    case Providers.CURSOR:
      return {
        ...CURSOR_PROBE,
        command: config.command ?? DEFAULT_CURSOR_COMMAND,
        cliEnv: CURSOR_CLI_ENV,
        cwdFiles: CURSOR_CWD_FILES,
        policy: CURSOR_VERSION_POLICY,
        interpretAuthOutput: interpretCursorAbout,
      };
    default:
      return undefined;
  }
}

/** Require positive billing evidence for this attempt. A login can change between jobs. */
export async function verifyExplanationSubscription(
  config: GeneratorConfig,
  env: Record<string, string | undefined>,
  log: Logger,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) {
    return false;
  }
  const selected = selectProbe(config);
  if (!selected || env[RUNTIME_MARKER_VAR] === COMPOSE_WORKER_RUNTIME) {
    return false;
  }
  const { policy, interpretAuthOutput, ...probe } = selected;
  let verified = false;
  try {
    const result = await probeHarnessCli({
      ...probe,
      env,
      log,
      signal,
      interpretVersionOutput: (stdout) => checkCliVersion(stdout, policy, true),
      interpretAuthOutput(stdout, stderr) {
        const auth = interpretAuthOutput(stdout, stderr);
        verified = auth.ok && auth.value === null;
        return auth;
      },
    });
    return result.ok && verified;
  } catch {
    return false;
  }
}
