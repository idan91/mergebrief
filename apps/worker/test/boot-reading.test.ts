// The reading a worker takes once at boot: which refusals stop the boot and
// which are logged while the worker starts.
import { ConfigErrorReasons, type ConfigError } from "generators";
import { ConnectionTypes } from "types/connections";
import { describe, expect, it } from "vitest";
import { captureLogger } from "./generate/helpers";
import { takeBootReading } from "../src/boot-reading";
import {
  ConnectionUnavailableError,
  RunSettingsError,
  type RunSettingsSource,
} from "../src/run-settings";

const CLI_MISSING: ConfigError = {
  code: "invalid",
  message: "the claude CLI is not installed",
  issues: ["the claude CLI is not installed"],
};

/** A source whose every reading throws `refusal`. */
function stubRefusingSource(refusal: unknown): RunSettingsSource {
  return {
    read: () => Promise.reject(refusal),
    current: () => undefined,
  };
}

describe("the boot reading", () => {
  it("starts on a stored block refused for good and logs it at error", async () => {
    const log = captureLogger();

    await expect(
      takeBootReading(
        stubRefusingSource(new RunSettingsError(CLI_MISSING)),
        log.logger,
      ),
    ).resolves.toBeUndefined();

    expect(log.readLines()).toMatchObject([
      {
        level: "error",
        msg: "worker composition: invalid generator configuration — the claude CLI is not installed; the worker starts, and every generation fails until an Operator saves a provider and model that run here",
      },
    ]);
  });

  it("throws on a refusal a retry may clear, so the process restarts", async () => {
    const refusal = new RunSettingsError({
      code: "invalid",
      message: "the provider did not answer",
      issues: ["the provider did not answer"],
      transient: true,
    });

    await expect(
      takeBootReading(stubRefusingSource(refusal), captureLogger().logger),
    ).rejects.toThrow(
      "worker composition: invalid generator configuration — the provider did not answer",
    );
  });

  it("starts on a CLI probe that gave no verdict and logs it at error", async () => {
    const log = captureLogger();
    const refusal = new RunSettingsError({
      code: "invalid",
      message: "the probe timed out",
      issues: ["claude: version probe timed out before completing"],
      transient: true,
      reason: ConfigErrorReasons.PROBE_NO_VERDICT,
    });

    await expect(
      takeBootReading(stubRefusingSource(refusal), log.logger),
    ).resolves.toBeUndefined();

    expect(log.readLines()).toMatchObject([
      {
        level: "error",
        msg: "worker composition: invalid generator configuration — claude: version probe timed out before completing; the worker starts, and each generation tries the CLI again",
      },
    ]);
  });

  it("starts the worker with a warning when the provider has no Connection", async () => {
    const log = captureLogger();
    const refusal = new ConnectionUnavailableError(
      ConnectionTypes.ANTHROPIC,
      "save a key for the Anthropic Connection",
    );

    await takeBootReading(stubRefusingSource(refusal), log.logger);

    expect(log.readLines()).toMatchObject([
      {
        level: "warn",
        msg: "worker composition: save a key for the Anthropic Connection; every generation fails until then",
        connectionType: ConnectionTypes.ANTHROPIC,
      },
    ]);
  });

  it("starts with no second line on an unreadable generator row", async () => {
    const log = captureLogger();
    const refusal = new RunSettingsError({
      ...CLI_MISSING,
      reason: ConfigErrorReasons.GENERATOR_ROW_UNREADABLE,
    });

    await takeBootReading(stubRefusingSource(refusal), log.logger);

    expect(log.readLines()).toEqual([]);
  });

  it("throws a failure that is no settings refusal", async () => {
    await expect(
      takeBootReading(
        stubRefusingSource(new Error("connection terminated")),
        captureLogger().logger,
      ),
    ).rejects.toThrow("connection terminated");
  });
});
