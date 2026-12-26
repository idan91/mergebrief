import { CombinedModels } from "types/combined";
import { Efforts, Providers } from "types/generator-config";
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
      repo: "octo/hello",
      guides: [],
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
  route: {
    provider: Providers.OPENAI,
    model: CombinedModels.ASTRA,
    effort: Efforts.MEDIUM,
  },
  connectionId: "connection",
  inputTokens: packet.inputTokens,
  maxOutputTokens: 900,
  timeoutMs: 2000,
  sources: [{ kind: ObservationKinds.REQUEST, reference: "pr", version: "2" }],
} satisfies CombinedInputs;

export const connection = {
  id: inputs.connectionId,
  host: "https://api.openai.com",
  verified: true,
  apiKey: "synthetic-api-key",
  secrets: [{ envVar: "OTHER_KEY", value: "synthetic-guard-value" }],
};

const NEW_NAME = { kind: "code", side: "new", start: 7, end: 7 };
const REPLY = {
  headline: "The exported name changes.",
  area: "Exports: the names other code imports.",
  why: "The old name was misleading.",
  outcomes: [
    {
      title: "New callers",
      explanation: "They see the new name.",
      first: NEW_NAME,
      related: [{ kind: "code", side: "new", start: 8, end: 8 }],
    },
    {
      title: "Prior callers",
      explanation: "They saw the old name.",
      first: { kind: "code", side: "old", start: 6, end: 6 },
    },
  ],
};
export const ANSWER = JSON.stringify(REPLY);
/** Points at a header row and past the end, so no passage can be verified. */
export const UNVERIFIED = JSON.stringify({
  ...REPLY,
  outcomes: [
    {
      ...REPLY.outcomes[0],
      first: { ...NEW_NAME, start: 2, end: 2 },
      related: [{ ...NEW_NAME, end: 999_999_999 }],
    },
  ],
});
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
    claimRetry: vi
      .fn<CombinedExplanationDeps["claimRetry"]>()
      .mockResolvedValue(true),
    validating: vi.fn().mockResolvedValue(true),
    settle: vi.fn(),
    keepRejected: vi.fn(),
  } satisfies CombinedExplanationDeps;
}
