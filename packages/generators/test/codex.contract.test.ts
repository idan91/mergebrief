import { CodexGenerator } from "../src/adapters/codex";
import { describeGeneratorContract } from "./contract";
import { makeShimContractHarness, SHIM_TIMEOUTS } from "./shim-contract";

describeGeneratorContract("codex (fake-codex shim)", () =>
  makeShimContractHarness({
    shimFile: "fake-codex.cjs",
    expectedOrigin: {
      provider: "codex",
      model: "codex-default",
      effort: "medium",
    },
    makeGenerator: ({ command, env }, failureDir) =>
      new CodexGenerator({
        command,
        failureDir,
        env,
        timeouts: { ...SHIM_TIMEOUTS, inactivityMs: 4000 },
      }),
  }),
);
