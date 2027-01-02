import { APIUserAbortError } from "openai";
import { createOpenAiCore } from "../src/adapters/openai";
import { describeGeneratorContract } from "./contract";
import { makeFetchContractHarness } from "./fetch-contract";

const MODEL = "gpt-test-1";

describeGeneratorContract("openai (fetch fixtures)", () =>
  makeFetchContractHarness({
    expectedOrigin: { provider: "openai", model: MODEL, effort: "medium" },
    isAbortRejection: (error) =>
      error instanceof APIUserAbortError ||
      (typeof error === "object" &&
        error !== null &&
        Reflect.get(error, "name") === "APIUserAbortError"),
    answerPreflight: (url) =>
      url.endsWith(`/models/${MODEL}`) ? Response.json({ id: MODEL }) : null,
    createCore: (fixtureFetch, failureDir) =>
      createOpenAiCore({
        apiKey: "test-key",
        model: MODEL,
        failureDir,
        fetch: fixtureFetch,
      }),
  }),
);
