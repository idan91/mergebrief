import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEnvKeyProvider } from "persistence";
import {
  readTestPostgresUrl,
  seedConnection,
  setTestDailyCap,
} from "persistence/testing";
import { DailyCaps } from "types/instance-settings";
import { expect, it, onTestFinished, vi } from "vitest";
import { ANSWER } from "../explanation-run/helpers";
import { openJourney } from "./helpers";

const url = readTestPostgresUrl(process.env);
const route = {
  provider: "claude-code",
  model: "claude-opus-5-5",
  effort: "medium",
} as const;
it.skipIf(!url)(
  "charges one run for a single inherited Claude Code launch",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "explanation-test-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const command = join(root, "claude");
    const log = join(root, "starts");
    const envelope = {
      type: "result",
      subtype: "success",
      is_error: false,
      result: "```json\n" + ANSWER + "\n```",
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
      { ...route, answer: { headline: "The exported name changes." } },
    ]);
    expect(await journey.countCharges()).toBe(1);
    expect(await journey.requestFresh()).toMatchObject({
      ok: true,
      value: { disposition: "reused" },
    });
    expect(await journey.countCharges()).toBe(1);
  },
);

it.skipIf(!url).each([
  [
    "counts a second launch when the title's change is missing",
    DailyCaps.UNLIMITED,
    2,
  ],
  ["keeps the first answer at the daily cap", 1, 1],
])("%s", async (_, cap, launches) => {
  const root = await mkdtemp(join(tmpdir(), "explanation-retry-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const command = join(root, "claude");
  const log = join(root, "starts");
  const reply = JSON.parse(ANSWER);
  const [outcome] = reply.outcomes;
  const answers = [2, 1].map((entry) =>
    JSON.stringify({
      type: "result",
      subtype: "success",
      is_error: false,
      result: JSON.stringify({
        ...reply,
        headline: `Explains entry ${entry}.`,
        outcomes: [{ ...outcome, entry }],
      }),
      usage: { input_tokens: 400, output_tokens: 100 },
    }),
  );
  await writeFile(
    command,
    `#!${process.execPath}
if (process.argv[2] === "--version") {console.log("2.1.307");process.exit(0)}
if (process.argv[2] === "auth") {console.log(JSON.stringify({authMethod:"claude.ai"}));process.exit(0)}
const fs=require("node:fs");
const again=fs.readFileSync(0,"utf8").includes("no main point for Changes entry 1,");
fs.appendFileSync(${JSON.stringify(log)}, "start\\n");
console.log(${JSON.stringify(answers)}[again ? 1 : 0]);
`,
    { mode: 0o700 },
  );
  const journey = await openJourney(url, { ...route, command });
  await setTestDailyCap(journey.handle, cap);
  await journey.requestFresh();
  await journey.drain();

  const starts = (await readFile(log, "utf8")).trim().split("\n");
  expect(starts).toHaveLength(launches);
  expect(await journey.countCharges()).toBe(launches);
  expect(await journey.readAnswers()).toMatchObject([
    { answer: { headline: `Explains entry ${launches === 2 ? 1 : 2}.` } },
  ]);
  expect(journey.readLogs()).toContainEqual(
    expect.objectContaining({
      evt: "explanation.retry",
      sent: launches === 2,
    }),
  );
});

it.skipIf(!url).each([
  ["old version", "0.1.0", "Logged in using ChatGPT"],
  ["unknown login", "0.163.0", "unknown"],
  ["API billing", "0.163.0", "Logged in using an API key"],
  ["unreadable Connection", "0.163.0", "Logged in using ChatGPT"],
])(
  "refuses %s before reserving or giving Codex the comparison",
  async (reason, version, login) => {
    const root = await mkdtemp(join(tmpdir(), "explanation-probe-"));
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
    const before = await journey.countCharges();
    const { id } = await journey.request();
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.countCharges()).toEqual(before);
    await expect(readFile(log)).rejects.toMatchObject({ code: "ENOENT" });
  },
);

it.skipIf(!url).each(["--version", "auth"])(
  "interrupts the %s probe on shutdown without starting another process",
  async (step) => {
    const root = await mkdtemp(join(tmpdir(), "explanation-cancel-"));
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
    const before = await journey.countCharges();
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
    expect(await journey.countCharges()).toEqual(before);
    expect(journey.fetch).not.toHaveBeenCalled();
  },
);

it.skipIf(!url).each(["codex", "cursor"] as const)(
  "warns about the selected %s version and remaining tools",
  async (provider) => {
    const root = await mkdtemp(join(tmpdir(), "explanation-warnings-"));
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
    expect(await journey.countCharges()).toBe(0);
  },
);
