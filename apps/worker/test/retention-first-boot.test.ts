// The two retention windows as the worker's first boot copies them: once,
// from the config file's `retention` block, and never again after.
import { createInstanceSettingsStore, readStoredRetention } from "persistence";
import { describe, expect, it } from "vitest";
import { seedInstanceSettings } from "../src/first-boot";
import { captureLogger } from "./generate/helpers";
import { loadBootConfig } from "./helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const silent = captureLogger().logger;

async function boot(contents: string): Promise<void> {
  await seedInstanceSettings(shared.handle, loadBootConfig(contents), silent);
}

async function readWindows() {
  const reading = await createInstanceSettingsStore(shared.handle).read();
  return readStoredRetention(reading.settings).retention;
}

describe("the retention windows after the worker's first boot", () => {
  it("are the file's block, copied once", async () => {
    await boot("retention:\n  pullRequestDays: 14\n  auditDays: 90\n");

    await boot("retention:\n  pullRequestDays: 1\n  auditDays: 30\n");

    expect(await readWindows()).toEqual({
      pullRequestDays: 14,
      auditDays: 90,
    });
  });

  it("keep forever when the file sets no retention block", async () => {
    await boot("");

    await boot("retention:\n  pullRequestDays: 1\n");

    expect(await readWindows()).toEqual({
      pullRequestDays: null,
      auditDays: null,
    });
  });
});
