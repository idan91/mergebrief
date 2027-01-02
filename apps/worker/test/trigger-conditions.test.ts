import { parseInstanceTriggerConditions } from "generators/trigger-conditions";
import {
  createInstanceSettingsReader,
  createInstanceSettingsStore,
} from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { InstanceConfigKeys } from "types/instance-config";
import { describe, expect, it } from "vitest";
import { seedInstanceSettings } from "../src/first-boot";
import {
  createSettingsTriggerConditions,
  type TriggerConditionsSource,
} from "../src/trigger-conditions";
import { captureLogger } from "./generate/helpers";
import { loadBootConfig } from "./helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const READY_FILE = "triggerConditions:\n  readyForReview: on\n";
const KEY = InstanceConfigKeys.TRIGGER_CONDITIONS;
const silent = captureLogger().logger;

async function boot(contents: string): Promise<void> {
  await seedInstanceSettings(shared.handle, loadBootConfig(contents), silent);
}

function openSource(
  log: Parameters<typeof createSettingsTriggerConditions>[1] = silent,
): TriggerConditionsSource {
  const store = createInstanceSettingsStore(shared.handle);
  return createSettingsTriggerConditions(
    createInstanceSettingsReader(store),
    log,
  );
}

function parseInstance(raw: unknown) {
  const parsed = parseInstanceTriggerConditions(raw);
  if (!parsed.ok) {
    throw new Error("the fixture block does not parse");
  }
  return parsed.value;
}

describe("the instance's trigger conditions after the first boot's copy", () => {
  it("are none for a file that sets no block", async () => {
    await boot("");

    expect(await openSource().read()).toEqual({ unreadable: false });
  });

  it("keep the first boot's block when the file is edited afterwards", async () => {
    await boot(READY_FILE);
    await boot("triggerConditions:\n  never: on\n");

    expect(await openSource().read()).toEqual({
      unreadable: false,
      block: parseInstance({ readyForReview: "on" }),
    });
  });

  it("follow a save on the next read, with no restart", async () => {
    await boot(READY_FILE);
    const source = openSource();
    await source.read();

    await setTestSettingValue(shared.handle, KEY, { labels: ["ready"] });

    expect(await source.read()).toEqual({
      unreadable: false,
      block: parseInstance({ labels: ["ready"] }),
    });
  });

  it("read an unparsable block as unreadable, logged once per reading", async () => {
    await boot("");
    await setTestSettingValue(shared.handle, KEY, { paths: ["secret/**"] });
    const captured = captureLogger();
    const source = openSource(captured.logger);

    const first = await source.read();
    await source.read();

    expect(first).toEqual({ unreadable: true });
    const errors = captured
      .readLines()
      .filter((line) => line["level"] === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.["key"]).toBe(KEY);
    expect(JSON.stringify(errors)).not.toContain("secret/**");
  });
});
