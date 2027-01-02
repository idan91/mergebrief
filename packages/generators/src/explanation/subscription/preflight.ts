import type { Logger } from "../../contract/generator";
import { Providers } from "types/generator-config";
import { Runtimes } from "types/runtime";
import { CLAUDE_PROBE } from "../../adapters/claudeCode";
import { CODEX_PROBE } from "../../adapters/codex";
import { CURSOR_PROBE } from "../../adapters/cursor";
import {
  DEFAULT_CLAUDE_COMMAND,
  DEFAULT_CODEX_COMMAND,
  DEFAULT_CURSOR_COMMAND,
  type GeneratorConfig,
} from "../../config/generator-config";
import { RUNTIME_MARKER_VAR } from "../../config/instancePolicy";
import { probeHarnessCli } from "../../harness/probe";
import { checkCliVersion } from "../../harness/version-floor";

function selectProbe(config: GeneratorConfig) {
  switch (config.provider) {
    case Providers.CLAUDE_CODE:
      return {
        ...CLAUDE_PROBE,
        command: config.command ?? DEFAULT_CLAUDE_COMMAND,
      };
    case Providers.CODEX:
      return {
        ...CODEX_PROBE,
        command: config.command ?? DEFAULT_CODEX_COMMAND,
      };
    case Providers.CURSOR:
      return {
        ...CURSOR_PROBE,
        command: config.command ?? DEFAULT_CURSOR_COMMAND,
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
  if (!selected || env[RUNTIME_MARKER_VAR] === Runtimes.COMPOSE_WORKER) {
    return false;
  }
  const { versionPolicy, interpretAuthOutput, ...probe } = selected;
  let verified = false;
  try {
    const result = await probeHarnessCli({
      ...probe,
      env,
      log,
      signal,
      interpretVersionOutput: (stdout) =>
        checkCliVersion(stdout, versionPolicy, true),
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
