import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Generation } from "../src/contract/generation";
import type { Generator } from "../src/contract/generator";
import type {
  ContractGeneratorHandle,
  ContractTurn,
  GeneratorContractHarness,
} from "./contract";
import { stubShimCommand, type ShimCommand } from "./helpers";

const SHIMS_DIR = join(dirname(fileURLToPath(import.meta.url)), "shims");

/**
 * Scaled-real timers: irrelevant for scripted turns (fast exits), small
 * enough that a scripting bug fails the test, not the suite.
 */
export const SHIM_TIMEOUTS = { hardMs: 8000, killGraceMs: 300 } as const;

interface ShimContractOptions {
  /** The fake binary's file name under `shims/`. */
  shimFile: string;
  expectedOrigin: Generation;
  makeGenerator(shim: ShimCommand, failureDir: string): Generator;
}

/**
 * Runs the shared conformance suite against real shim processes (fake the
 * binary, never the spawn): each floor attempt spawns a fresh shim whose
 * scripted turn comes from turns.json; stdin/argv per attempt are recorded for
 * the feedback assertions.
 */
export function makeShimContractHarness({
  shimFile,
  expectedOrigin,
  makeGenerator,
}: ShimContractOptions): GeneratorContractHarness {
  let abortReason: Error | null = null;
  let scriptDir = "";

  return {
    expectedOrigin,
    // No CLI has a refusal signal to classify; a refusal arrives as ordinary
    // text and falls to the schema floor.
    supportsRefusal: false,
    isAbortRejection: (error) => abortReason !== null && error === abortReason,
    make(turns: readonly ContractTurn[], failureDir: string) {
      // Inside failureDir: the contract suite's afterEach removes it, so
      // script fixtures never accumulate across runs. dumps() only counts
      // *.failed.json entries, so the extra directory is invisible to it.
      scriptDir = mkdtempSync(join(failureDir, "script-"));
      const scripted = turns.map((turn) => {
        if ("abort" in turn) {
          return { hang: true };
        }
        if ("refusal" in turn) {
          throw new Error(`${expectedOrigin.provider} has no refusal turn`);
        }
        return { output: turn.raw };
      });
      writeFileSync(join(scriptDir, "turns.json"), JSON.stringify(scripted));

      const counter = join(scriptDir, "counter");
      const controller = new AbortController();
      const wantsAbort = turns.some((turn) => "abort" in turn);
      if (wantsAbort) {
        abortReason = new Error("contract abort");
        // Abort only after the shim demonstrably STARTED (it writes the
        // counter file first thing). A fixed delay could abort before the
        // spawn under CI load and break the one-attempt assertion. The
        // fail-safe keeps a scripting bug from hanging the test.
        const started = Date.now();
        const poll = setInterval(() => {
          if (existsSync(counter) || Date.now() - started > 3000) {
            clearInterval(poll);
            controller.abort(abortReason);
          }
        }, 20);
      }

      const shim = stubShimCommand(join(SHIMS_DIR, shimFile), {
        ...process.env,
        SHIM_SCENARIO: "scripted",
        SHIM_SCRIPT_DIR: scriptDir,
      });

      const handle: ContractGeneratorHandle = {
        generator: makeGenerator(shim, failureDir),
        attempts: () =>
          existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0,
        feedbackSeen: () => {
          const stdin = join(scriptDir, "stdin-1.txt");
          return existsSync(stdin) ? readFileSync(stdin, "utf8") : null;
        },
      };
      if (wantsAbort) {
        handle.signal = controller.signal;
      }
      return handle;
    },
  };
}
