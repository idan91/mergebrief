import { ANSWER, UNVERIFIED, makeResponse } from "../explanation-run/helpers";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { FAILURE_DUMP_SUFFIX } from "generators";
import {
  createConnectionStore,
  createIngestRoutines,
  createTenantRepository,
  dispatchExplanation,
  readExplanationJob,
} from "persistence";
import {
  EXPLANATION_INPUT_TOKENS,
  EXPLANATION_SETTING_KEY,
  ExplanationModes,
} from "brief-core/explanation-policy";
import { GENERATED_FILE, GENERATED_ROW, policy, pull } from "./consts";
import { readTestPostgresUrl, setTestSettingValue } from "persistence/testing";
import { ExplanationAttemptStates } from "types/explanation";
import { expect, it, vi } from "vitest";

import { openJourney, type Journey } from "./helpers";
import { QueueTasks } from "types";
import { ctx, PR_REF } from "../generate/helpers";
import { PrStates } from "types/pull-requests";

const url = readTestPostgresUrl(process.env);

function expectExplanationBody(body: unknown, inputTokens: number) {
  if (typeof body !== "string") {
    throw new Error("Missing explanation request body");
  }
  expect(inputTokens).toBe(Buffer.byteLength(body));
  const sent: unknown = JSON.parse(body);
  const title = JSON.stringify(pull.title);
  const description = JSON.stringify(pull.body);
  const goal =
    '{"status":"met","goal":"Export the new name.","quote":"export it as after"}';
  const term = '{"term":"Export","meaning":"A name other code can import."}';
  const changes =
    '{"number":1,"title":"Rename the export","summary":"before is now after."},' +
    '{"number":2,"title":"Update the callers","summary":"Callers use after."}';
  const shortened = `{"file":"${GENERATED_FILE}","added":1,"removed":0}`;
  expect(body).not.toContain(JSON.stringify(GENERATED_ROW).slice(1, -1));
  expect(sent).toMatchObject({
    input: expect.stringContaining(
      `Title: ${title}\nDescription: ${description}\nGoals: [${goal}]\nTerms: [${term}]\nChanges: [${changes}]\nShortened: [${shortened}]\n\n1 diff --git`,
    ),
  });
}

async function mergePullRequest(journey: Journey) {
  const reader = await journey.openReader();
  expect.assert(reader);
  const closedAt = new Date();
  const repo = createTenantRepository(journey.handle, ctx);
  await repo.pullRequests.upsert({
    repoId: pull.repoId,
    prNumber: PR_REF.prNumber,
    state: PrStates.MERGED,
    closedAt,
  });
  journey.authorize.mockResolvedValue({
    ...reader,
    fetchPullRequest: async () => ({
      ok: true,
      value: { ...pull, state: PrStates.CLOSED, merged: true, closedAt },
    }),
  });
}

it.skipIf(!url).each(["new", "waiting"])(
  "keeps a %s merged request away from the previous worker",
  async (state) => {
    const journey = await openJourney(url);
    const waiting = state === "waiting" ? await journey.request() : undefined;
    await mergePullRequest(journey);
    const receipt = await journey.request();
    const expected = waiting
      ? { id: waiting.id, disposition: "joined" }
      : { disposition: "queued" };
    expect(receipt).toMatchObject(expected);
    const { id } = receipt;
    expect(await journey.drain([QueueTasks.EXPLANATION])).toEqual([]);
    expect(await journey.request()).toMatchObject({
      id,
      disposition: "joined",
    });
    expect(await journey.drain([QueueTasks.EXPLANATION])).toEqual([]);
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.status(id)).toMatchObject({ state: "completed" });
    expect(await journey.countCharges()).toBe(1);
  },
);

it.skipIf(!url)(
  "replaces a claimed ordinary job before the old worker can send",
  async () => {
    const journey = await openJourney(url);
    const first = await journey.request();
    let replacement: bigint | undefined;
    journey.fetch.mockImplementationOnce(async () => {
      await mergePullRequest(journey);
      const next = await journey.request();
      replacement = next.id;
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    expect(await journey.drain([QueueTasks.EXPLANATION])).toEqual([first.id]);
    expect(replacement).toBeDefined();
    expect(replacement).not.toBe(first.id);
    expect(await journey.status(first.id)).toMatchObject({ state: "failed" });
    expect(await journey.countCharges()).toBe(0);
    expect(await journey.request()).toMatchObject({
      id: replacement,
      disposition: "joined",
    });
    expect(await journey.drain()).toEqual([replacement]);
    expect(await journey.readAnswers()).toHaveLength(1);
    expect(await journey.countCharges()).toBe(1);
  },
);

it.skipIf(!url)(
  "keeps a live merge on the new worker when an older read joins",
  async () => {
    const journey = await openJourney(url);
    const { id } = await journey.request(journey.inputs, true);
    expect(await journey.drain([QueueTasks.EXPLANATION])).toEqual([]);
    expect(await journey.request()).toMatchObject({
      id,
      disposition: "joined",
    });
    expect(await journey.drain([QueueTasks.EXPLANATION])).toEqual([]);
    await mergePullRequest(journey);
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.status(id)).toMatchObject({ state: "completed" });
    expect(await journey.countCharges()).toBe(1);
  },
);

async function renameMergedRepository(journey: Journey, repoSlug: string) {
  const repo = createTenantRepository(journey.handle, ctx);
  await repo.pullRequests.upsert({
    repoId: pull.repoId,
    prNumber: PR_REF.prNumber,
    state: PrStates.MERGED,
    closedAt: new Date(),
    repoSlug,
  });
}

it.skipIf(!url).each(["confirmation", "webhook"])(
  "finishes one merged request when a %s renames the repository during measurement",
  async (source) => {
    const journey = await openJourney(url);
    await mergePullRequest(journey);
    await renameMergedRepository(journey, "octo/former");
    const { id } = await journey.request();
    const first = await readExplanationJob(journey.handle, id);
    expect(first?.repoSlug).toBe("octo/former");
    const joined: bigint[] = [];
    journey.fetch.mockImplementationOnce(async () => {
      if (source === "webhook") {
        await renameMergedRepository(journey, pull.repoFullName);
      }
      const confirmations = await Promise.all([
        journey.request(undefined, true),
        journey.request(undefined, true),
      ]);
      joined.push(...confirmations.map((receipt) => receipt.id));
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    const delivered = await journey.drain();
    expect(joined).toEqual([id, id]);
    expect(await journey.status(id)).toMatchObject({ state: "completed" });
    expect(delivered).toEqual([id, id]);
    expect(await journey.request(undefined, true)).toMatchObject({
      id,
      disposition: "reused",
    });
    expect(await journey.drain()).toEqual([]);
    expect(await journey.readAnswers()).toHaveLength(1);
    expect(await journey.countCharges()).toBe(1);
  },
);

it.skipIf(!url).each(["active", "revoked"])(
  "rechecks an %s session when the repository changes name before measurement",
  async (session) => {
    const journey = await openJourney(url);
    await mergePullRequest(journey);
    await renameMergedRepository(journey, "octo/former");
    const { id } = await journey.request();
    journey.authorize.mockImplementationOnce(async () => {
      await journey.request(undefined, true);
      if (session === "revoked") {
        await journey.endSessions();
      }
      return undefined;
    });
    const delivered = await journey.drain();
    const active = session === "active";
    expect(delivered).toEqual(active ? [id, id] : [id]);
    expect(await journey.countCharges()).toBe(active ? 1 : 0);
    expect(journey.fetch).toHaveBeenCalledTimes(active ? 2 : 0);
    expect(await journey.status(id)).toMatchObject({
      state: active ? "completed" : "failed",
    });
  },
);

it.skipIf(!url)(
  "keeps one charge when a merged repository changes name after dispatch",
  async () => {
    const journey = await openJourney(url);
    await mergePullRequest(journey);
    await renameMergedRepository(journey, "octo/former");
    const { id } = await journey.request();
    const waiting = await readExplanationJob(journey.handle, id);
    expect.assert(waiting);
    const sent = await dispatchExplanation(
      journey.handle,
      waiting,
      undefined,
      undefined,
      true,
    );
    expect(sent.ok).toBe(true);
    expect(await journey.request(undefined, true)).toMatchObject({
      id,
      disposition: "joined",
    });
    expect(await journey.drain()).toEqual([id]);
    expect(journey.fetch).not.toHaveBeenCalled();
    expect(await journey.countCharges()).toBe(1);
  },
);

it.skipIf(!url).each(["GitHub", "webhook"])(
  "blocks an unmerged close from %s after counting",
  async (source) => {
    const journey = await openJourney(url);
    const { id } = await journey.request();
    const reader = await journey.openReader();
    expect.assert(reader);
    const ingest = createIngestRoutines(journey.handle, ctx);
    let closedByWebhook = false;
    const readPull = vi.fn(async () => {
      const closedAt = new Date();
      const closed = {
        ...pull,
        state: PrStates.CLOSED,
        merged: false,
        closedAt,
      };
      if (source === "webhook") {
        const recorded = await ingest.recordState({
          repoId: pull.repoId,
          prNumber: PR_REF.prNumber,
          state: PrStates.CLOSED,
          baseSha: pull.baseSha,
          closedAt,
        });
        closedByWebhook = recorded.applied;
        return { ok: true, value: pull } as const;
      }
      return { ok: true, value: closed } as const;
    });
    journey.fetch.mockImplementationOnce(async () => {
      journey.authorize.mockResolvedValue({
        ...reader,
        fetchPullRequest: readPull,
      });
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    expect(await journey.drain()).toEqual([id]);
    expect(closedByWebhook).toBe(source === "webhook");
    const expectedState =
      source === "webhook" ? PrStates.OPEN : PrStates.CLOSED;
    expect(readPull).toHaveResolvedWith(
      expect.objectContaining({
        ok: true,
        value: expect.objectContaining({ state: expectedState, merged: false }),
      }),
    );
    expect(journey.fetch.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      "https://api.openai.com/v1/responses/input_tokens",
    ]);
    expect(await journey.countCharges()).toBe(0);
    expect(await journey.readAnswers()).toEqual([]);
    expect(await journey.status(id)).toMatchObject({ state: "failed" });
  },
);

it.skipIf(!url).each(["replaced", "retained"])(
  "refuses a charge when a merge %s the last read head",
  async (stamp) => {
    const journey = await openJourney(url);
    const { id } = await journey.request();
    const reader = await journey.openReader();
    expect.assert(reader);
    const ingest = createIngestRoutines(journey.handle, ctx);
    journey.fetch.mockImplementationOnce(async () => {
      journey.authorize.mockResolvedValue({
        ...reader,
        fetchPullRequest: async () => {
          const changed =
            stamp === "replaced" ? { mergedHeadSha: "d".repeat(40) } : {};
          await ingest.recordState({
            repoId: pull.repoId,
            prNumber: PR_REF.prNumber,
            state: PrStates.MERGED,
            baseSha: pull.baseSha,
            closedAt: new Date(),
            ...changed,
          });
          return { ok: true, value: pull };
        },
      });
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.countCharges()).toBe(0);
    expect(journey.fetch).toHaveBeenCalledOnce();
    expect(await journey.readAnswers()).toEqual([]);
  },
);

it.skipIf(!url)(
  "finishes a reviewer request when the quoted revision merges before dispatch",
  async () => {
    const journey = await openJourney(url);
    const { id } = await journey.request();
    await mergePullRequest(journey);
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.status(id)).toMatchObject({ state: "completed" });
    expect(await journey.readAnswers()).toMatchObject([
      { packetDigest: journey.inputs.packetDigest },
    ]);
    expect(await journey.countCharges()).toBe(1);
  },
);

it.skipIf(!url)(
  "joins concurrent requests and reuses the answer after one Graphile delivery",
  async () => {
    const {
      request,
      requestFresh,
      countCharges,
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
    expect(await countCharges()).toBe(0);

    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.map(([endpoint]) => endpoint)).toEqual([
      "https://api.openai.com/v1/responses/input_tokens",
      "https://api.openai.com/v1/responses",
    ]);
    const init = fetch.mock.calls[1]?.[1];
    expect(init?.method).toBe("POST");
    expectExplanationBody(init?.body, inputs.inputTokens);

    const answers = await readAnswers();
    expect(answers).toMatchObject([
      {
        packetDigest: inputs.packetDigest,
        answer: {
          headline: "The exported name changes.",
          area: "Exports: the names other code imports.",
          why: "The old name was misleading.",
          shortened: [GENERATED_FILE],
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
    const charged = await countCharges();
    expect(charged).toBe(1);

    await replay(id);
    expect(await request()).toMatchObject({
      id,
      disposition: "reused",
      state: ExplanationAttemptStates.COMPLETED,
    });
    expect(await requestFresh()).toMatchObject({
      ok: true,
      value: { id, disposition: "reused" },
    });
    expect(await drain()).toEqual([]);
    expect(await readAnswers()).toEqual(answers);
    expect(await countCharges()).toEqual(charged);
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);

it.skipIf(!url)(
  "charges a second run when a reviewer asks again after a broken one",
  async () => {
    const { request, drain, countCharges, fetch, readAnswers } =
      await openJourney(url);
    const counted = { object: "response.input_tokens", input_tokens: 700 };
    fetch.mockResolvedValueOnce(Response.json(counted));
    fetch.mockRejectedValueOnce(new Error("connection reset"));
    const { id } = await request();
    expect(await drain()).toEqual([id]);
    expect(await readAnswers()).toEqual([]);
    expect(await countCharges()).toBe(1);

    const again = await request();
    expect(again).toMatchObject({ disposition: "queued" });
    expect(again.id).not.toBe(id);
    expect(await drain()).toEqual([again.id]);
    expect(await readAnswers()).toHaveLength(1);
    expect(await countCharges()).toBe(2);
  },
);

it.skipIf(!url)(
  "makes no second call on a Connection removed during the first",
  async () => {
    const journey = await openJourney(url);
    const { id } = await journey.request();
    const count = journey.fetch.getMockImplementation();
    const reply = JSON.parse(ANSWER);
    const outcomes = [{ ...reply.outcomes[0], entry: 2 }];
    const missed = JSON.stringify({ ...reply, outcomes });
    const generations: unknown[] = [];
    journey.fetch.mockImplementation(async (address, init) => {
      if (address !== "https://api.openai.com/v1/responses") {
        return count?.(address, init) ?? Response.error();
      }
      generations.push(init);
      await createConnectionStore(journey.handle).remove("openai");
      return makeResponse(missed);
    });
    await journey.replay(id);

    expect(generations).toHaveLength(1);
    expect(await journey.countCharges()).toBe(1);
    expect(await journey.readAnswers()).toHaveLength(1);
  },
);

it.skipIf(!url)(
  "retains one charge and sends nothing when a worker restarts after dispatch but before the POST",
  async () => {
    const { handle, request, drain, countCharges, fetch, readAnswers } =
      await openJourney(url);
    const { id } = await request();
    const waiting = await readExplanationJob(handle, id);
    if (!waiting) {
      throw new Error("Missing waiting attempt");
    }
    expect(await dispatchExplanation(handle, waiting)).toMatchObject({
      ok: true,
    });
    const reserved = await countCharges();
    expect(reserved).toBe(1);

    expect(await drain()).toEqual([id]);
    expect(await request()).toMatchObject({ id, disposition: "joined" });
    expect(await readAnswers()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(await countCharges()).toEqual(reserved);
  },
);

it.skipIf(!url)(
  "refuses an excessive provider input count before charging or generating",
  async () => {
    const journey = await openJourney(url);
    const { request, drain, fetch, countCharges, readAnswers } = journey;
    fetch.mockResolvedValueOnce(
      Response.json({
        object: "response.input_tokens",
        input_tokens: EXPLANATION_INPUT_TOKENS + 1,
      }),
    );
    const { id } = await request();
    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toBe(
      "https://api.openai.com/v1/responses/input_tokens",
    );
    expect(await countCharges()).toBe(0);
    expect(await readAnswers()).toEqual([]);
    expect(journey.readLogs()).toEqual([
      expect.objectContaining({
        evt: "explanation.skip",
        attemptId: String(id),
        reason: "input-limit",
      }),
    ]);
    expect(await journey.readFailure(id)).toBe("input-limit");
  },
);

it.skipIf(!url)(
  "sends a request the provider counts above the estimate but under the limit",
  async () => {
    const { request, drain, fetch, countCharges, inputs, readAnswers } =
      await openJourney(url);
    fetch.mockResolvedValueOnce(
      Response.json({
        object: "response.input_tokens",
        input_tokens: inputs.inputTokens + 1,
      }),
    );
    const { id } = await request();
    expect(await drain()).toEqual([id]);
    expect(await countCharges()).toBe(1);
    expect(await readAnswers()).toHaveLength(1);
  },
);

it.skipIf(!url)(
  "names a count the provider did not give apart from one over the limit",
  async () => {
    const journey = await openJourney(url);
    journey.fetch.mockResolvedValueOnce(new Response(null, { status: 500 }));
    const { id } = await journey.request();
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.countCharges()).toBe(0);
    expect(await journey.readFailure(id)).toBe("unavailable");
    expect(journey.readLogs()).toEqual([
      expect.objectContaining({ attemptId: String(id), reason: "input-count" }),
    ]);
  },
);

it.skipIf(!url)(
  "names a failed access check apart from a missing pull request",
  async () => {
    const journey = await openJourney(url);
    const reader = await journey.openReader();
    const { id } = await journey.request();
    journey.authorize
      .mockResolvedValueOnce(reader)
      .mockResolvedValueOnce(reader)
      .mockResolvedValueOnce(reader)
      .mockRejectedValueOnce(new Error("connection terminated"));
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.countCharges()).toBe(0);
    const line = { attemptId: String(id) };
    expect(journey.readLogs()).toEqual([
      expect.objectContaining({
        ...line,
        level: "warn",
        evt: "explanation.step.fail",
        headSha: journey.inputs.headSha,
        step: "access-check",
        error: "connection terminated",
      }),
      expect.objectContaining({
        ...line,
        evt: "explanation.skip",
        reason: "access-check-failed",
      }),
    ]);
  },
);

it.skipIf(!url)(
  "rechecks the waiting attempt after counting and before reserving",
  async () => {
    const { request, drain, fetch, countCharges, handle, readAnswers } =
      await openJourney(url);
    const { id } = await request();
    fetch.mockImplementationOnce(async () => {
      await setTestSettingValue(handle, EXPLANATION_SETTING_KEY, {
        ...policy,
        mode: ExplanationModes.OFF,
      });
      return Response.json({
        object: "response.input_tokens",
        input_tokens: 700,
      });
    });
    expect(await drain()).toEqual([id]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(await countCharges()).toBe(0);
    expect(await readAnswers()).toEqual([]);
  },
);

it.skipIf(!url)(
  "rechecks GitHub access after the count before sending",
  async () => {
    const { request, drain, fetch, authorize, countCharges } =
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
    expect(await countCharges()).toBe(0);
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
    expect(await journey.countCharges()).toBe(0);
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

it.skipIf(!url)(
  "logs why a waiting request could not be prepared again",
  async () => {
    const journey = await openJourney(url);
    const { id } = await journey.request();
    await journey.moveKey("https://llm.example.internal");
    expect(await journey.drain()).toEqual([id]);
    expect(await journey.readFailure(id)).toBe("unavailable");
    expect(journey.readLogs()).toEqual([
      expect.objectContaining({
        evt: "explanation.skip",
        attemptId: String(id),
        reason: "custom-address",
      }),
    ]);
  },
);

it.skipIf(!url).each(["not-text", "not-a-blob"] as const)(
  "leaves out only the quote of a file that is %s",
  async (code) => {
    const journey = await openJourney(url);
    const reader = await journey.openReader();
    if (!reader) {
      throw new Error("Missing reader");
    }
    const { headSha } = journey.inputs;
    const error = { code, message: "unreadable" };
    journey.authorize.mockResolvedValue({
      ...reader,
      fetchRepoFile: async (file) =>
        file.ref === headSha
          ? { ok: false, error }
          : reader.fetchRepoFile(file),
    });
    const { id } = await journey.request();
    expect(await journey.drain()).toEqual([id]);
    const [stored] = await journey.readAnswers();
    expect(stored?.answer.outcomes).toMatchObject([
      { title: "Prior callers", first: { ref: journey.inputs.mergeBaseSha } },
    ]);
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
        evt: "explanation.fail",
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
        new RegExp(`^explanation-${id}-.*${FAILURE_DUMP_SUFFIX}$`),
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
    expect(await journey.countCharges()).toBe(1);
  },
);

it.skipIf(!url)(
  "names a key sealed for a custom address instead of using it",
  async () => {
    const journey = await openJourney(url);
    await journey.moveKey("https://llm.example.internal");
    expect(await journey.requestFresh()).toEqual({
      ok: false,
      error: "custom-address",
    });
    expect(journey.fetch).not.toHaveBeenCalled();
  },
);

it.skipIf(!url)(
  "delays an explanation refused for the rate, and charges it once",
  async () => {
    const { request, drain, countCharges, fetch, readAnswers } =
      await openJourney(url);
    const refusal = { error: { code: "rate_limit_exceeded" } };
    const counted = { object: "response.input_tokens", input_tokens: 700 };
    fetch.mockResolvedValueOnce(Response.json(refusal, { status: 429 }));
    fetch.mockResolvedValueOnce(Response.json(counted));
    fetch.mockResolvedValueOnce(Response.json(refusal, { status: 429 }));
    const { id } = await request();

    expect(await drain()).toEqual([id]);

    expect(fetch).toHaveBeenCalledTimes(4);
    expect(await readAnswers()).toHaveLength(1);
    expect(await countCharges()).toBe(1);
  },
);
