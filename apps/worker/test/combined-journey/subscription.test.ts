import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTestPostgresUrl } from "persistence/testing";
import { expect, it, onTestFinished } from "vitest";
import { ANSWER } from "../combined-explanation/helpers";
import { openJourney } from "./helpers";

const url = readTestPostgresUrl(process.env);
const route = {
  provider: "claude-code",
  model: "claude-opus-5-5",
  effort: "medium",
} as const;
it.skipIf(!url)(
  "uses a single subscribed Claude Code launch without an API connection",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "combined-test-"));
    onTestFinished(() => rm(root, { recursive: true, force: true }));
    const command = join(root, "claude");
    const log = join(root, "starts");
    const envelope = {
      type: "result",
      subtype: "success",
      is_error: false,
      result: ANSWER,
      usage: { input_tokens: 400, output_tokens: 100 },
    };
    const script = `#!${process.execPath}
const fs=require("node:fs");
const input=fs.readFileSync(0,"utf8");
if (!input.includes('export const name = "after";')) process.exit(1);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2))+"\\n");
console.log(${JSON.stringify(JSON.stringify(envelope))});
`;
    await writeFile(command, script, { mode: 0o700 });
    const journey = await openJourney(url, { ...route, command });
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
  },
);
