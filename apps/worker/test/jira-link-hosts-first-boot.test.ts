// The Jira link hosts as the worker's first boot copies them: once, from the
// config file's Jira entry, as the api's first boot does.
import { readStoredJiraLinkHosts } from "generators/tracker-connections";
import { createInstanceSettingsStore } from "persistence";
import { describe, expect, it } from "vitest";
import { seedInstanceSettings } from "../src/first-boot";
import { captureLogger } from "./generate/helpers";
import { loadBootConfig } from "./helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const silent = captureLogger().logger;

function makeJiraFile(linkHost: string): string {
  return [
    "contextSources:",
    "  - type: jira",
    "    site: acme.atlassian.net",
    "    linkHosts:",
    `      - ${linkHost}`,
    "",
  ].join("\n");
}

async function boot(contents: string): Promise<void> {
  await seedInstanceSettings(shared.handle, loadBootConfig(contents), silent);
}

async function readLinkHosts() {
  const reading = await createInstanceSettingsStore(shared.handle).read();
  return readStoredJiraLinkHosts(reading.settings);
}

describe("the Jira link hosts after the worker's first boot", () => {
  it("are the file's Jira entry's, copied once", async () => {
    await boot(makeJiraFile("jira.acme.example"));

    await boot(makeJiraFile("other.acme.example"));

    expect(await readLinkHosts()).toEqual({
      hosts: ["jira.acme.example"],
      unreadable: false,
    });
  });
});
