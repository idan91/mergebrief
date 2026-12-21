import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEnvKeyProvider } from "persistence";
import { readTestPostgresUrl, seedConnection } from "persistence/testing";
import { expect, it, onTestFinished, vi } from "vitest";
import { ANSWER } from "../combined-explanation/helpers";
import { openJourney } from "./helpers";

const url = readTestPostgresUrl(process.env);
const route = {
  provider: "claude-code",
  model: "claude-opus-5-5",
  effort: "medium",
} as const;
it.skipIf(!url)(
  "shares the Brief budget for one inherited Claude Code launch",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "combined-test-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const command = join(root, "claude");
    const log = join(root, "starts");
    const envelope = {
      type: "result",
      subtype: "success",
      is_error: false,
      result: ANSWER.replace("1. New callers\n", "**1. New callers** ")
        .replace("2. Prior callers", "## **2. Prior callers**")
        .replace("## Evidence", "**Evidence:**"),
      usage: { input_tokens: 400, output_tokens: 100 },
    };
    const script = `#!${process.execPath}
if (process.argv[2] === "--version") {console.log("2.1.307");process.exit(0)}
if (process.argv[2] === "auth") {console.log(JSON.stringify({authMethod:"claude.ai"}));process.exit(0)}
const fs=require("node:fs");
const input=fs.readFileSync(0,"utf8");
if (!input.includes('export const name = "after";')) process.exit(1);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2))+"\\n");
console.log(${JSON.stringify(JSON.stringify(envelope))});
`;
    await writeFile(command, script, { mode: 0o700 });
    const journey = await openJourney(url, { ...route, command }, true);
    expect(journey.inputs.route).toEqual(route);
    expect(journey.inputs.connectionId).toBeUndefined();
    expect(journey.inputs.reservedMicros).toBeUndefined();
    const [first, second] = await Promise.all([
      journey.request(),
      journey.request(),
    ]);
    expect(second.id).toBe(first.id);
    await journey.drain();
    await journey.replay(first.id);
    expect(journey.fetch).not.toHaveBeenCalled();
    const launches = (await readFile(log, "utf8")).trim().split("\n");
    expect(launches).toHaveLength(1);
    expect(JSON.parse(launches[0] ?? "null")).toContain(route.model);
    expect(await journey.readAnswers()).toMatchObject([
      { ...route, answer: { lead: "The exported name changes." } },
    ]);
    expect((await journey.readMeter()).provider.runs).toBe(1);
    expect(await journey.requestFresh()).toMatchObject({
      ok: true,
      value: { disposition: "reused" },
    });
    expect((await journey.readMeter()).instance.runs).toBe(1);
  },
);

it.skipIf(!url).each([
  ["old version", "0.1.0", "Logged in using ChatGPT"],
  ["unknown login", "0.163.0", "unknown"],
  ["API billing", "0.163.0", "Logged in using an API key"],
  ["unreadable Connection", "0.163.0", "Logged in using ChatGPT"],
])(
  "refuses %s before reserving or giving Codex the comparison",
  async (reason, version, login) => {
    const root = await mkdtemp(join(tmpdir(), "combined-probe-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const command = join(root, "codex");
    const log = join(root, "launch");
    await writeFile(
      command,
      `#!${process.execPath}
if(process.argv[2]==="--version") console.log(${JSON.stringify(version)});
else if(process.argv[2]==="login") console.log(${JSON.stringify(login)});
else require("node:fs").writeFileSync(${JSON.stringify(log)},"launched");
`,
      { mode: 0o700 },
    );
    const journey = await openJourney(url, {
      provider: "codex",
      model: "gpt-6.3-astra",
      command,
    });
    if (reason === "unreadable Connection") {
      await seedConnection(journey.handle, {
        type: "openai",
        state: "active",
        host: "https://api.openai.com",
        secret: "synthetic",
        lastCheckAt: new Date(),
        keyProvider: createEnvKeyProvider({
          OTHER: Buffer.alloc(32).toString("base64"),
        }),
        keyRef: "OTHER",
      });
    }
    const before = await journey.readMeter();
    const { id } = await journey.request();
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.readMeter()).toEqual(before);
    await expect(readFile(log)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it.skipIf(!url).each(["--version", "auth"])(
  "interrupts the %s probe on shutdown without starting another process",
  async (step) => {
    const root = await mkdtemp(join(tmpdir(), "combined-cancel-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const command = join(root, "claude");
    const log = join(root, "starts");
    await writeFile(
      command,
      `#!${process.execPath}
const fs = require("node:fs");
const record = value => fs.appendFileSync(${JSON.stringify(log)}, value+"\\n");
const step = process.argv[2];
process.once("SIGINT", () => { record("interrupted"); process.exit(0) });
record(step);
const response = step === "--version" ? "2.1.307" : JSON.stringify({authMethod:"claude.ai"});
setTimeout(() => console.log(response), step === ${JSON.stringify(step)} ? 1500 : 0);
`,
      { mode: 0o700 },
    );
    const journey = await openJourney(url, { ...route, command });
    const before = await journey.readMeter();
    const { id } = await journey.request();
    const controller = new AbortController();
    const run = journey.replay(id, controller.signal);
    await vi.waitFor(
      async () => {
        expect(await readFile(log, "utf8")).toContain(step);
      },
      { timeout: 5000 },
    );
    controller.abort();
    await run;
    const steps = step === "auth" ? ["--version", "auth"] : ["--version"];
    expect((await readFile(log, "utf8")).trim().split("\n")).toEqual([
      ...steps,
      "interrupted",
    ]);
    expect(await journey.readMeter()).toEqual(before);
    expect(journey.fetch).not.toHaveBeenCalled();
  },
);

it.skipIf(!url).each(["codex", "cursor"] as const)(
  "warns about the selected %s version and remaining tools",
  async (provider) => {
    const root = await mkdtemp(join(tmpdir(), "combined-warnings-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const command = join(root, provider);
    await writeFile(
      command,
      `#!${process.execPath}
switch(process.argv[2]) {
  case "--version": console.log("2099.1.1 private-version-text");break;
  case "login": console.log("Logged in using ChatGPT private-login-text");break;
  case "about": console.log(JSON.stringify({userEmail:"private-login-text"}));break;
  default: process.exit(1);
}
`,
      { mode: 0o700 },
    );
    const journey = await openJourney(url, {
      provider,
      command,
      model: "gpt-6.3-astra",
    });
    const { id } = await journey.request();
    expect(await journey.drain()).toEqual([id]);
    const lines = journey.readLogs();
    expect(lines).toEqual([
      expect.objectContaining({
        level: "warn",
        msg: expect.stringContaining("2099.1.1 is newer"),
      }),
      expect.objectContaining({
        level: "warn",
        evt: "generator.tool-access",
        provider,
      }),
      expect.objectContaining({
        level: "warn",
        reason: "transport",
        dispatch: "uncertain",
      }),
    ]);
    expect(JSON.stringify(lines)).not.toContain("private-");
  },
);

it.skipIf(!url)(
  "refuses an unlisted repository removed from its installation before generation",
  async () => {
    const journey = await openJourney(
      url,
      { ...route, command: "/nonexistent" },
      true,
    );
    await journey.request();
    journey.membership.mockReturnValue(false);
    await journey.drain();
    expect(journey.membership).toHaveBeenCalledOnce();
    expect(journey.fetch).not.toHaveBeenCalled();
    expect((await journey.readMeter()).instance.runs).toBe(0);
  },
);
