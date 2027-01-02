import { ExplanationModels } from "types/explanation";
import { Efforts, Providers } from "types/generator-config";
import {
  EXPLANATION_FILTER_SHA256,
  EXPLANATION_PROMPT,
  EXPLANATION_PROMPT_SHA256,
} from "brief-core/explanation-answer";
import {
  buildExplanationPacket,
  type ExplanationPacket,
  type ExplanationPacketInput,
} from "brief-core/explanation-packet";
import { ObservationKinds, type ExplanationInputs } from "persistence";
import { vi, type Mock } from "vitest";
import type { ExplanationDeps } from "../../src/task/explanation-run/types";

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

export const meter = {
  enforcesInputLimit: true,
  framingTokens: 10,
  measurePacket: (text: string) => Buffer.byteLength(text),
};

export function makePacketInput(
  title: string,
  path = "name.ts",
): ExplanationPacketInput {
  return {
    prompt: EXPLANATION_PROMPT,
    title,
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
    diff: DIFF.replaceAll("name.ts", path),
  };
}

export function buildPacket(
  title: string,
  path = "name.ts",
): ExplanationPacket {
  const built = buildExplanationPacket(
    makePacketInput(title, path),
    EXPLANATION_PROMPT_SHA256,
    meter,
  );
  if (!built.ok) {
    throw new Error(built.error);
  }
  return built.value;
}

export const packet = buildPacket("Names");
export const inputs = {
  baseSha: packet.baseSha,
  headSha: packet.headSha,
  mergeBaseSha: packet.mergeBaseSha,
  packetDigest: packet.digest,
  briefDigest: "d".repeat(64),
  configurationDigest: "e".repeat(64),
  promptDigest: EXPLANATION_PROMPT_SHA256,
  filterDigest: EXPLANATION_FILTER_SHA256,
  settingsRevision: "4",
  route: {
    provider: Providers.OPENAI,
    model: ExplanationModels.ASTRA,
    effort: Efforts.MEDIUM,
  },
  connectionId: "connection",
  inputTokens: packet.inputTokens,
  maxOutputTokens: 900,
  timeoutMs: 2000,
  sources: [{ kind: ObservationKinds.REQUEST, reference: "pr", version: "2" }],
} satisfies ExplanationInputs;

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
type PreparedResult = Extract<
  Awaited<ReturnType<ExplanationDeps["reprepare"]>>,
  { ok: true }
>;
type Prepared = PreparedResult["value"];

export const usage = { inputTokens: 40, outputTokens: 20, reasoningTokens: 5 };

export function makeResponse(text = ANSWER, measured = true) {
  return Response.json({
    status: "completed",
    model: ExplanationModels.ASTRA,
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

/** What the worker rebuilds before it sends: one packet, unless told otherwise. */
export function makePrepared(changes: Partial<Prepared> = {}): PreparedResult {
  const whole = {
    packets: [packet],
    unread: [],
    requestText: "",
    estimatedTokens: packet.inputTokens,
    isSplit: false,
  };
  return { ok: true, value: { inputs, ...whole, ...changes } };
}

export interface StubbedDeps {
  readonly readQueued: Mock<ExplanationDeps["readQueued"]>;
  readonly reprepare: Mock<ExplanationDeps["reprepare"]>;
  readonly checkAccess: Mock<ExplanationDeps["checkAccess"]>;
  readonly stop: Mock<ExplanationDeps["stop"]>;
  readonly dispatch: Mock<ExplanationDeps["dispatch"]>;
  readonly openConnection: Mock<ExplanationDeps["openConnection"]>;
  readonly fetch: Mock;
  readonly readFile: Mock<ExplanationDeps["readFile"]>;
  readonly claimRetry: Mock<ExplanationDeps["claimRetry"]>;
  readonly releaseRetry: Mock<ExplanationDeps["releaseRetry"]>;
  readonly readConcurrency: Mock<ExplanationDeps["readConcurrency"]>;
  readonly validating: Mock<ExplanationDeps["validating"]>;
  readonly settle: Mock<ExplanationDeps["settle"]>;
  readonly keepRejected: Mock<ExplanationDeps["keepRejected"]>;
  readonly reportError: Mock<ExplanationDeps["reportError"]>;
}

export function makeDeps(): StubbedDeps {
  return {
    readQueued: vi
      .fn<ExplanationDeps["readQueued"]>()
      .mockResolvedValue(inputs),
    reprepare: vi
      .fn<ExplanationDeps["reprepare"]>()
      .mockResolvedValue(makePrepared()),
    checkAccess: vi
      .fn<ExplanationDeps["checkAccess"]>()
      .mockResolvedValue({ ok: true, value: { current: true } }),
    stop: vi.fn<ExplanationDeps["stop"]>(),
    dispatch: vi
      .fn<ExplanationDeps["dispatch"]>()
      .mockResolvedValue({ ok: true, value: { runId: RUN } }),
    openConnection: vi
      .fn<ExplanationDeps["openConnection"]>()
      .mockResolvedValue({ ok: true, value: connection }),
    fetch: vi.fn().mockImplementation(async () => makeResponse()),
    readFile: vi
      .fn<ExplanationDeps["readFile"]>()
      .mockImplementation(async (_id, { ref }) => {
        const name = ref === inputs.headSha ? "after" : "before";
        return { ok: true, value: `export const name = "${name}";\nkeep();\n` };
      }),
    claimRetry: vi.fn<ExplanationDeps["claimRetry"]>().mockResolvedValue(true),
    releaseRetry: vi.fn<ExplanationDeps["releaseRetry"]>().mockResolvedValue(),
    readConcurrency: vi
      .fn<ExplanationDeps["readConcurrency"]>()
      .mockResolvedValue(2),
    validating: vi.fn<ExplanationDeps["validating"]>().mockResolvedValue(true),
    settle: vi.fn<ExplanationDeps["settle"]>(),
    keepRejected: vi.fn<ExplanationDeps["keepRejected"]>(),
    reportError: vi.fn<ExplanationDeps["reportError"]>(),
  } satisfies ExplanationDeps;
}
