import { CombinedModels } from "types/combined";
import { Efforts } from "types/generator-config";
import {
  COMBINED_FILTER_SHA256,
  COMBINED_PROMPT,
  COMBINED_PROMPT_SHA256,
} from "brief-core/combined-answer";
import { buildCombinedPacket } from "brief-core/combined-packet";
import { ObservationKinds, type CombinedInputs } from "persistence";
import { vi } from "vitest";
import type { CombinedExplanationDeps } from "../../src/task/combined-explanation/types";

export const ID = "attempt";
export const RUN = "run";
const DIFF = `diff --git a/name.ts b/name.ts
index 1111111..2222222 100644
--- a/name.ts
+++ b/name.ts
@@ -1,2 +1,2 @@
-export const name = "before";
+export const name = "after";
 keep();
diff --git a/other.ts b/other.ts
index 3333333..4444444 100644
--- a/other.ts
+++ b/other.ts
@@ -1 +1 @@
-before();
+after();
`;

function buildPacket() {
  const built = buildCombinedPacket(
    {
      prompt: COMBINED_PROMPT,
      title: "Names",
      description: "Change the exported name.",
      baseSha: "a".repeat(40),
      headSha: "b".repeat(40),
      mergeBaseSha: "c".repeat(40),
      complete: true,
      expectedFileCount: 2,
      additions: 2,
      deletions: 2,
      diff: DIFF,
    },
    COMBINED_PROMPT_SHA256,
    {
      enforcesInputLimit: true,
      framingTokens: 10,
      measurePacket: (text) => Buffer.byteLength(text),
    },
  );
  if (!built.ok) {
    throw new Error(built.error);
  }
  return built.value;
}

export const packet = buildPacket();
export const inputs = {
  baseSha: packet.baseSha,
  headSha: packet.headSha,
  mergeBaseSha: packet.mergeBaseSha,
  packetDigest: packet.digest,
  briefDigest: "d".repeat(64),
  configurationDigest: "e".repeat(64),
  promptDigest: COMBINED_PROMPT_SHA256,
  filterDigest: COMBINED_FILTER_SHA256,
  settingsRevision: "4",
  connectionId: "connection",
  inputTokens: packet.inputTokens,
  maxOutputTokens: 900,
  reservedMicros: 29,
  timeoutMs: 2000,
  update: false,
  sources: [{ kind: ObservationKinds.REQUEST, reference: "pr", version: "2" }],
} satisfies CombinedInputs;

export const connection = {
  id: inputs.connectionId,
  host: "https://api.openai.com",
  verified: true,
  apiKey: "synthetic-api-key",
  secrets: [{ envVar: "OTHER_KEY", value: "synthetic-guard-value" }],
};

export const ANSWER = `The exported name changes.

1. New callers
They see the new name.
2. Prior callers
They saw the old name.

## Evidence
1 | first | code | new | 7
2 | first | code | old | 6
1 | related | code | new | 8`;
export const usage = { inputTokens: 40, outputTokens: 20, reasoningTokens: 5 };

export function makeResponse(text = ANSWER, measured = true) {
  return Response.json({
    status: "completed",
    model: CombinedModels.ASTRA,
    reasoning: { effort: Efforts.MEDIUM },
    output: [
      {
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text }],
      },
    ],
    usage: measured
      ? {
          input_tokens: 40,
          output_tokens: 20,
          output_tokens_details: { reasoning_tokens: 5 },
        }
      : undefined,
  });
}

export function makeDeps() {
  return {
    readQueued: vi
      .fn<CombinedExplanationDeps["readQueued"]>()
      .mockResolvedValue(inputs),
    reprepare: vi
      .fn<CombinedExplanationDeps["reprepare"]>()
      .mockResolvedValue({ ok: true, value: { inputs, packet } }),
    checkAccess: vi
      .fn<CombinedExplanationDeps["checkAccess"]>()
      .mockResolvedValue({ ok: true, value: { current: true } }),
    stop: vi.fn(),
    dispatch: vi
      .fn<CombinedExplanationDeps["dispatch"]>()
      .mockResolvedValue({ ok: true, value: { runId: RUN } }),
    openConnection: vi
      .fn<CombinedExplanationDeps["openConnection"]>()
      .mockResolvedValue({ ok: true, value: connection }),
    fetch: vi.fn().mockImplementation(async () => makeResponse()),
    readFile: vi
      .fn<CombinedExplanationDeps["readFile"]>()
      .mockImplementation(async (_id, { ref }) => {
        const name = ref === inputs.headSha ? "after" : "before";
        return { ok: true, value: `export const name = "${name}";\nkeep();\n` };
      }),
    validating: vi.fn().mockResolvedValue(true),
    settle: vi.fn(),
  } satisfies CombinedExplanationDeps;
}
