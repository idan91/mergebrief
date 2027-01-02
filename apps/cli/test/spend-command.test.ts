import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AccessLevels } from "types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ExitCodes } from "../src/exit";
import { startCliApiHarness, type CliApiHarness } from "./harness/api";
import { runCliOffline } from "./harness/offline";
import {
  createOnlineCli,
  readWireBody,
  REVIEWER_ID,
  type OnlineCli,
} from "./harness/online";

const DAILY_CAP = 50;

describe("spend command over the real api app", () => {
  let world: CliApiHarness;
  let cli: OnlineCli;

  beforeEach(async () => {
    const instanceDir = mkdtempSync(join(tmpdir(), "mb-instance-"));
    const configPath = join(instanceDir, "mergebrief.config.yaml");
    writeFileSync(
      configPath,
      `operators:\n  - ${String(REVIEWER_ID)}\nspend:\n  maxGenerationsPerDay: ${DAILY_CAP}\n`,
    );
    world = await startCliApiHarness({ configPath });
    cli = createOnlineCli(world);
  });

  afterEach(async () => {
    await world.close();
  });

  it("spend --json is the Operator's body verbatim; the TTY arm is one line", async () => {
    const token = await cli.login(AccessLevels.READ);

    const json = await cli.run(["spend", "--json"]);
    const reference = await readWireBody(world, token, "/api/spend");

    expect(json.code).toBe(ExitCodes.OK);
    expect(json.out).toBe(reference);

    const tty = await cli.run(["spend"]);

    expect(tty.code).toBe(ExitCodes.OK);
    expect(tty.out).toBe(
      `0 of ${DAILY_CAP} runs started today · resets at 00:00 UTC\n`,
    );
  });
});

describe("spend command over a scripted answer", () => {
  it("prints the large-run breakdown the body carries", async () => {
    const body = JSON.stringify({
      startedRuns: 17,
      cap: DAILY_CAP,
      largeRuns: { runs: 2, units: 12 },
      dayStartedAt: "2026-10-28T00:00:00.000Z",
      resetsAt: "2026-10-29T00:00:00.000Z",
    });

    const run = await runCliOffline(["spend"], {
      routes: [{ method: "GET", path: "/api/spend", body }],
    });

    expect(run.code).toBe(ExitCodes.OK);
    expect(run.out).toBe(
      `17 of ${DAILY_CAP} runs started today · 2 runs briefed in parts took 12 of them · resets at 00:00 UTC\n`,
    );
  });
});
