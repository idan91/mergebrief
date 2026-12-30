import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createVitest, type Vitest } from "vitest/node";

const API_DIR = fileURLToPath(new URL("..", import.meta.url));
const REQUESTED_WORKERS = 2;

let vitest: Vitest | undefined;

afterEach(async () => {
  await vitest?.close();
});

describe("api test projects", () => {
  it("run on the number of workers the command line asks for", async () => {
    vi.stubEnv("VITEST_MAX_WORKERS", undefined);
    vitest = await createVitest("test", {
      root: API_DIR,
      watch: false,
      maxWorkers: REQUESTED_WORKERS,
    });
    const { config, projects } = vitest;
    // Vitest reads a project's own count first, then the root's.
    const workerCounts = projects.map((project) => [
      project.name,
      project.config.maxWorkers || config.maxWorkers,
    ]);

    expect(workerCounts).toEqual([
      ["threads", REQUESTED_WORKERS],
      ["forks", REQUESTED_WORKERS],
    ]);
  });
});
