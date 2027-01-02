import { ClaudeCodeGenerator } from "../src/adapters/claudeCode";
import { describeGeneratorContract } from "./contract";
import { makeShimContractHarness, SHIM_TIMEOUTS } from "./shim-contract";

describeGeneratorContract("claude-code (fake-claude shim)", () =>
  makeShimContractHarness({
    shimFile: "fake-claude.cjs",
    expectedOrigin: {
      provider: "claude-code",
      model: "claude-opus-5-5",
      effort: null,
    },
    makeGenerator: ({ command, env }, failureDir) =>
      new ClaudeCodeGenerator({
        command,
        failureDir,
        env,
        timeouts: { ...SHIM_TIMEOUTS, inactivityMs: 4000 },
      }),
  }),
);
