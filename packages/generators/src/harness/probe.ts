import type { Result } from "types/utils";
import {
  ConfigErrorReasons,
  configError,
  GeneratorError,
  GeneratorErrorKinds,
  type ConfigError,
} from "../contract/errors";
import type { Logger } from "../contract/generator";
import { redactSecrets } from "./redact";
import {
  runHarnessProcess,
  type HarnessCliEnv,
  type HarnessRunArgs,
  type HarnessRunResult,
  type HarnessTimeouts,
} from "./run";
import type { CliVersionPolicy } from "./version-floor";
import {
  createHarnessWorkDir,
  removeHarnessWorkDir,
  type HarnessCwdFile,
} from "./work-dir";

/**
 * A probe that ended with no verdict (a timeout, a signal, a spawn the system
 * refused) says nothing of the config, so a retry may pass. The reason lets a
 * boot tell it from a network fault: a CLI that hangs on every run would
 * otherwise restart the process for good.
 */
const NO_VERDICT = {
  transient: true,
  reason: ConfigErrorReasons.PROBE_NO_VERDICT,
} as const;

export interface HarnessProbeArgs {
  command: string;
  versionArgv: readonly string[];
  /**
   * Auth preflight argv; nonzero exit = not authenticated. REQUIRED, a
   * probe that skips auth would let an unauthenticated CLI limp into jobs.
   * An adapter whose CLI has no status command supplies its best equivalent.
   */
  authArgv: readonly string[];
  /** Human hint appended to the auth failure (e.g. "run `claude /login`"). */
  authFailureHint: string;
  /** Probe ceiling per invocation (default 10 s). */
  timeoutMs?: number;
  signal?: AbortSignal | undefined;
  env: Record<string, string | undefined>;
  /** The same allowlist extras generation spawns with. */
  cliEnv: HarnessCliEnv;
  /** The same cwd files generation spawns with, so both read one config. */
  cwdFiles?: readonly HarnessCwdFile[];
  /** Sink for interpreter warnings; absent = warnings are dropped. */
  log?: Logger;
  /**
   * Adapter-owned read of a SUCCESSFUL version probe's stdout (exit 0,
   * failures keep their generic verdicts above). `ok` carries an optional
   * warning; an error refuses boot (the version floor).
   */
  interpretVersionOutput?: (
    stdout: string,
  ) => Result<string | null, ConfigError>;
  /**
   * Adapter-owned read of a SUCCESSFUL auth preflight's output (exit 0,
   * the CLI says "authenticated"; this decides whether that credential is
   * also the RIGHT one). `ok` carries an optional warning; an error refuses
   * boot (fail-loud, same contract as the generic checks). Some CLIs print
   * the verdict on stderr, so the first KB of it rides along.
   */
  interpretAuthOutput?: (
    stdout: string,
    stderr: string,
  ) => Result<string | null, ConfigError>;
}

/** What checking one CLI takes, whoever asks: the startup check or the explanation preflight. */
export interface HarnessProbeProfile extends Pick<
  HarnessProbeArgs,
  "versionArgv" | "authArgv" | "authFailureHint" | "cliEnv" | "cwdFiles"
> {
  readonly versionPolicy: CliVersionPolicy;
  readonly interpretAuthOutput: NonNullable<
    HarnessProbeArgs["interpretAuthOutput"]
  >;
}

/** Both probe steps share a cwd shaped like generation's, so they read the same CLI config. */
export async function probeHarnessCli(
  args: HarnessProbeArgs,
): Promise<Result<void, ConfigError>> {
  const workDir = createHarnessWorkDir("harness-probe-", args.cwdFiles);
  try {
    return await runHarnessProbes(args, workDir.cwd);
  } finally {
    removeHarnessWorkDir(workDir, args.log);
  }
}

async function runHarnessProbes(
  args: HarnessProbeArgs,
  cwd: string,
): Promise<Result<void, ConfigError>> {
  const timeouts: HarnessTimeouts = {
    hardMs: args.timeoutMs ?? 10_000,
    inactivityMs: args.timeoutMs ?? 10_000,
    killGraceMs: 1_000,
  };
  const base: Omit<HarnessRunArgs, "argv"> = {
    command: args.command,
    stdin: "",
    timeouts,
    env: args.env,
    cliEnv: args.cliEnv,
    cwd,
  };

  if (args.signal) {
    base.signal = args.signal;
  }

  let version: HarnessRunResult;
  try {
    version = await runHarnessProcess({ ...base, argv: args.versionArgv });
  } catch (error) {
    if (error instanceof GeneratorError) {
      // Only a missing binary earns the PATH remediation; a system-level
      // spawn failure (EMFILE et al) reports itself (message is code-only,
      // never stderr content).
      if (error.kind === GeneratorErrorKinds.CLI_MISSING) {
        return configError([`${args.command}: not found on PATH`]);
      }
      return configError([error.message], NO_VERDICT);
    }
    throw error;
  }
  if (version.timedOut) {
    return configError(
      [`${args.command}: version probe timed out before completing`],
      NO_VERDICT,
    );
  }
  if (version.exitCode === null) {
    return configError(
      [`${args.command}: version probe failed (exit signal)`],
      NO_VERDICT,
    );
  }
  if (version.exitCode !== 0) {
    return configError([
      `${args.command}: version probe failed (exit ${version.exitCode})`,
    ]);
  }
  // Interpreter strings may embed untrusted CLI stdout: redact at this boundary
  // so the no-secrets invariant holds regardless of adapter discipline.
  if (args.interpretVersionOutput) {
    const verdict = args.interpretVersionOutput(version.stdout);
    if (!verdict.ok) {
      return configError(verdict.error.issues.map(redactSecrets));
    }
    if (verdict.value !== null) {
      args.log?.(redactSecrets(verdict.value));
    }
  }

  let auth: HarnessRunResult;
  try {
    auth = await runHarnessProcess({ ...base, argv: args.authArgv });
  } catch (error) {
    if (error instanceof GeneratorError) {
      if (error.kind === GeneratorErrorKinds.CLI_MISSING) {
        return configError([
          `${args.command}: auth preflight could not run — binary disappeared mid-probe`,
        ]);
      }
      return configError(
        [`${args.command}: auth preflight could not run — ${error.message}`],
        NO_VERDICT,
      );
    }
    throw error;
  }
  if (auth.timedOut) {
    // A hung preflight is NOT an auth verdict, telling an authenticated
    // operator to log in again would be a false diagnosis.
    return configError(
      [`${args.command}: auth preflight timed out before completing`],
      NO_VERDICT,
    );
  }
  if (auth.exitCode === null) {
    // Killed by an external signal, no auth verdict was produced; the
    // login hint would be a false diagnosis (same honesty rule as timeouts).
    return configError(
      [
        `${args.command}: auth preflight terminated by signal ${auth.exitSignal ?? "unknown"} before completing`,
      ],
      NO_VERDICT,
    );
  }
  if (auth.exitCode !== 0) {
    return configError([
      `${args.command}: not authenticated — ${args.authFailureHint}`,
    ]);
  }
  if (args.interpretAuthOutput) {
    const verdict = args.interpretAuthOutput(auth.stdout, auth.stderrHead);
    if (!verdict.ok) {
      // Same redaction boundary on the refusal path (transient never applies:
      // a wrong billing route is deterministic config, not a flaky network).
      return configError(verdict.error.issues.map(redactSecrets));
    }
    if (verdict.value !== null) {
      args.log?.(redactSecrets(verdict.value));
    }
  }

  return { ok: true, value: undefined };
}
