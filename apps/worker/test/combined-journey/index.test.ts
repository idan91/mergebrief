import { UNVERIFIED, makeResponse } from "../combined-explanation/helpers";
import { hash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { FAILURE_DUMP_SUFFIX } from "generators";
import { OPENAI_COMBINED_ROUTE } from "generators/combined-body";
import { dispatchCombined, finishCombined, readCombinedJob } from "persistence";
import {
  readCombinedPolicy,
  COMBINED_SETTING_KEY,
} from "brief-core/combined-policy";
import { policy } from "./consts";
import { readTestPostgresUrl, setTestSettingValue } from "persistence/testing";
import { CombinedAttemptStates } from "types/combined";
import { expect, it } from "vitest";

import { openJourney } from "./helpers";

const url = readTestPostgresUrl(process.env);

function expectCombinedBody(body: unknown, inputTokens: number) {
  if (typeof body !== "string") {
    throw new Error("Missing Combined request body");
  }
  expect(inputTokens).toBe(
    Buffer.byteLength(body) + OPENAI_COMBINED_ROUTE.framingTokens,
  );
  const sent: unknown = JSON.parse(body);
  expect(sent).toMatchObject({
    input: expect.stringContaining(
      "Title: Maintenance update\nDescription: Updates the project.",
    ),
  });
}

it.skipIf(!url)(
  "joins concurrent requests and reuses the answer after one Graphile delivery",
  async () => {
    const {
      request,
      requestFresh,
      readMeter,
      drain,
      fetch,
      readAnswers,
      replay,
      inputs,
    } = await openJourney(url);
    const receipts = await Promise.all([request(), request(), request()]);
    const { id } = receipts[0];
    expect(receipts.map((receipt) => receipt.id)).toEqual([id, id, id]);
    const dispositions = receipts.map((receipt) => receipt.disposition);
    expect(dispositions.toSorted()).toEqual(["joined", "joined", "queued"]);
    expect((await readMeter()).instance.runs).toBe(0);

    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      "https://api.openai.com/v1/responses/input_tokens",
      "https://api.openai.com/v1/responses",
    ]);
    const init = fetch.mock.calls[1]?.[1];
    expect(init?.method).toBe("POST");
    expectCombinedBody(init?.body, inputs.inputTokens);

    const answers = await readAnswers();
    expect(answers).toMatchObject([
      {
        packetDigest: inputs.packetDigest,
        answer: {
          headline: "The exported name changes.",
          summary: "Callers must follow it.",
          outcomes: [
            {
              first: {
                ref: inputs.headSha,
                lines: ['export const name = "after";'],
              },
            },
            {
              first: {
                ref: inputs.mergeBaseSha,
                lines: ['export const name = "before";'],
              },
            },
          ],
        },
      },
    ]);
    const charged = await readMeter();
    expect(charged.instance.runs).toBe(1);

    await replay(id);
    expect(await request()).toMatchObject({
      id,
      disposition: "reused",
      state: CombinedAttemptStates.COMPLETED,
    });
    expect(await requestFresh()).toMatchObject({
      ok: true,
      value: { id, disposition: "reused" },
    });
    expect(await drain()).toEqual([]);
    expect(await readAnswers()).toEqual(answers);
    expect(await readMeter()).toEqual(charged);
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);

it.skipIf(!url)(
  "retains one charge and sends nothing when a worker restarts after dispatch but before the POST",
  async () => {
    const { handle, request, drain, readMeter, fetch, readAnswers } =
      await openJourney(url);
    const { id } = await request();
    const waiting = await readCombinedJob(handle, id);
    if (!waiting) {
      throw new Error("Missing waiting attempt");
    }
    const runId = await dispatchCombined(
      handle,
      waiting,
      OPENAI_COMBINED_ROUTE.transport,
    );
    expect(runId).toBeTypeOf("string");
    const reserved = await readMeter();
    expect(reserved.instance.runs).toBe(1);

    expect(await drain()).toEqual([id]);
    expect(await request()).toMatchObject({ id, disposition: "joined" });
    expect(await readAnswers()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(await readMeter()).toEqual(reserved);
  },
);

it.skipIf(!url)(
  "keeps the original request reachable after 100 newer discussions",
  async () => {
    const { request, addDiscussion, drain, fetch, readAnswers } =
      await openJourney(url);
    const { id } = await request();
    await addDiscussion();
    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await readAnswers()).toHaveLength(1);
  },
);

it.skipIf(!url)(
  "refuses an excessive provider input count before charging or generating",
  async () => {
    const { request, drain, fetch, readMeter, inputs, readAnswers } =
      await openJourney(url);
    fetch.mockResolvedValueOnce(
      Response.json({
        object: "response.input_tokens",
        input_tokens: inputs.inputTokens + 1,
      }),
    );
    const { id } = await request();
    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "https://api.openai.com/v1/responses/input_tokens",
    );
    expect((await readMeter()).instance.runs).toBe(0);
    expect(await readAnswers()).toEqual([]);
  },
);

it.skipIf(!url)(
  "rechecks the waiting attempt after counting and before reserving",
  async () => {
    const { request, drain, fetch, readMeter, handle, readAnswers } =
      await openJourney(url);
    const { id } = await request();
    fetch.mockImplementationOnce(async () => {
      await setTestSettingValue(handle, COMBINED_SETTING_KEY, {
        ...policy,
        display: false,
      });
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledOnce();
    expect((await readMeter()).instance.runs).toBe(0);
    expect(await readAnswers()).toEqual([]);
  },
);

it.skipIf(!url)(
  "rechecks GitHub access after the count before sending",
  async () => {
    const { request, drain, fetch, authorize, readMeter } =
      await openJourney(url);
    const { id } = await request();
    fetch.mockImplementationOnce(async () => {
      authorize.mockResolvedValue(undefined);
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledOnce();
    expect((await readMeter()).instance.runs).toBe(0);
  },
);

it.skipIf(!url)(
  "ignores duplicate deliveries during the provider count",
  async () => {
    const { request, drain, fetch, replay, readAnswers } =
      await openJourney(url);
    const { id } = await request();
    fetch.mockImplementationOnce(async () => {
      await replay(id);
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await readAnswers()).toHaveLength(1);
  },
);

it.skipIf(!url)(
  "joins a pre-upgrade uncertain Astra request without spending again",
  async () => {
    const journey = await openJourney(url);
    const effective = readCombinedPolicy(
      policy,
      policy.repositories[0]!.repoId,
    );
    const { route: _selected, ...inputs } = journey.inputs;
    const configurationDigest = hash(
      "sha256",
      JSON.stringify({ policy: effective, route: OPENAI_COMBINED_ROUTE }),
    );
    const { id } = await journey.request({ ...inputs, configurationDigest });
    const waiting = await readCombinedJob(journey.handle, id);
    if (!waiting) {
      throw new Error("Missing legacy attempt");
    }
    const runId = await dispatchCombined(
      journey.handle,
      waiting,
      OPENAI_COMBINED_ROUTE.transport,
    );
    if (!runId) {
      throw new Error("Missing legacy reservation");
    }
    await finishCombined(journey.handle, waiting, {
      state: "uncertain",
      runId,
    });
    expect(await journey.request()).toMatchObject({
      id,
      disposition: "joined",
      state: "uncertain",
    });
    await journey.drain();
    expect(journey.fetch).not.toHaveBeenCalled();
    expect((await journey.readMeter()).instance.runs).toBe(1);
  },
);

async function queueRoutedRequest() {
  const providerRouting = { zdr: true, only: ["permitted"] };
  const model = "openai/gpt-5.4";
  const journey = await openJourney(url, {
    provider: "openrouter",
    model,
    providerRouting,
  });
  const { id } = await journey.request();
  return { journey, providerRouting, model, id };
}
it.skipIf(!url)(
  "refuses changed OpenRouter restrictions after confirmation",
  async () => {
    const { journey, providerRouting, id } = await queueRoutedRequest();
    providerRouting.only[0] = "different";
    expect(await journey.drain()).toEqual([id]);
    expect(journey.fetch).not.toHaveBeenCalled();
    expect((await journey.readMeter()).instance.runs).toBe(0);
  },
);

it.skipIf(!url)(
  "keeps OpenRouter restrictions on the measured dispatch",
  async () => {
    const { journey, providerRouting, id, model } = await queueRoutedRequest();
    expect(await journey.drain()).toEqual([id]);
    expect(journey.fetch).toHaveBeenCalledTimes(1);
    const body = journey.fetch.mock.calls[0]?.[1]?.body;
    if (typeof body !== "string") {
      throw new Error("Missing OpenRouter body");
    }
    expect(Buffer.byteLength(body)).toBe(journey.inputs.inputTokens);
    expect(JSON.parse(body)).toMatchObject({
      model,
      provider: {
        ...providerRouting,
        require_parameters: true,
        data_collection: "deny",
        allow_fallbacks: false,
      },
    });
  },
);

const LEAKED_TOKEN = "Bearer private-answer-token";
it.skipIf(!url).each([
  ["no-json", `private-answer ${LEAKED_TOKEN}`],
  ["no-verified-passage", UNVERIFIED],
])(
  "keeps a %s reply for diagnosis without a repeat dispatch",
  async (failure, text) => {
    const journey = await openJourney(url);
    const { id } = await journey.request();
    journey.fetch
      .mockResolvedValueOnce(
        Response.json({ object: "response.input_tokens", input_tokens: 700 }),
      )
      .mockResolvedValueOnce(makeResponse(text));
    expect(await journey.drain()).toEqual([id]);
    await journey.replay(id);
    expect(await journey.status(id)).toMatchObject({
      state: "failed",
      reason: "validation",
    });
    expect(journey.readLogs()).toContainEqual(
      expect.objectContaining({
        level: "warn",
        evt: "combined.fail",
        reason: failure,
        attemptId: String(id),
        headSha: journey.inputs.headSha,
      }),
    );
    expect(JSON.stringify(journey.readLogs())).not.toContain("private-answer");
    expect(await journey.readFailure(id)).toBe(failure);

    const dumps = await readdir(journey.failureDir);
    expect(dumps).toEqual([
      expect.stringMatching(
        new RegExp(`^combined-${id}-.*${FAILURE_DUMP_SUFFIX}$`),
      ),
    ]);
    const file = join(journey.failureDir, dumps[0] ?? "");
    const kept = JSON.parse(await readFile(file, "utf8"));
    expect(kept).toEqual({
      error: failure,
      raw: text.replace(LEAKED_TOKEN, "Bearer (redacted)"),
    });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(journey.fetch).toHaveBeenCalledTimes(2);
    expect(await journey.readAnswers()).toEqual([]);
    expect((await journey.readMeter()).instance.runs).toBe(1);
  },
);
