import { CursorGenerator } from "../src/adapters/cursor";
import { describeGeneratorContract } from "./contract";
import { makeShimContractHarness, SHIM_TIMEOUTS } from "./shim-contract";

describeGeneratorContract("cursor (fake-cursor shim)", () =>
  makeShimContractHarness({
    shimFile: "fake-cursor.cjs",
    // No model configured: the CLI's own default runs, so the stamp is the
    // sentinel and effort has no bracket to ride (capabilities note §3).
    expectedOrigin: {
      provider: "cursor",
      model: "cursor-default",
      effort: null,
    },
    makeGenerator: ({ command, env }, failureDir) =>
      new CursorGenerator({
        command,
        failureDir,
        env,
        timeouts: SHIM_TIMEOUTS,
      }),
  }),
);
