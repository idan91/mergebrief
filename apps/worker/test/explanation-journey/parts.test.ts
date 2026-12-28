import { createConnectionStore } from "persistence";
import { setTestSettingValue } from "persistence/testing";
import { InstanceConfigKeys } from "types/instance-config";
import { setTimeout } from "node:timers/promises";
import { JOIN_PROMPT } from "brief-core/explanation-join";
import {
  EXPLANATION_INPUT_TOKENS,
  ExplanationModes,
  SPLIT_EXPLANATION_TIMEOUT_MS,
} from "brief-core/explanation-policy";
import { GitHubApiErrorCodes } from "github";
import { QueueTasks } from "types/jobs";
import { expect, it, vi } from "vitest";
import { z } from "zod/v4";
import { makeResponse } from "../explanation-run/helpers";
import { openJourney, type AddedFile } from "./helpers";

const url = process.env["MERGEBRIEF_TEST_POSTGRES_URL"];
const COUNT_URL = "https://api.openai.com/v1/responses/input_tokens";
const ROW_COUNT = 600;
const ROW_LENGTH = 1_000;
/** Each reads and splits a megabyte twice, beside the database's other suites. */
const TIMEOUT_MS = 20_000;
/** Longer than the other part takes to read its files. */
const CHECK_MS = 50;
/** What GitHub gives when it is briefly down. */
const UNAVAILABLE = {
  ok: false,
  error: { code: GitHubApiErrorCodes.REQUEST_FAILED, message: "down" },
} as const;

/** Two of these are more than one request may hold. */
function makeLargeFile(name: string): AddedFile {
  const lines = Array.from({ length: ROW_COUNT }, (_, at) =>
    `${name} ${at} `.padEnd(ROW_LENGTH, "x"),
  );
  return { path: `src/${name}.ts`, lines };
}

const added = ["booking", "refund"].map(makeLargeFile);

function openLargeJourney(files: readonly AddedFile[] = added) {
  return openJourney(url, undefined, false, files);
}

function makeCount(tokens: number) {
  return Response.json({
    object: "response.input_tokens",
    input_tokens: tokens,
  });
}

function answerJoin() {
  const points = Array.from({ length: 10 }, (_, at) => at + 1);
  const section = { title: "Trips", text: "Two new files.", points };
  const reply = { headline: "Trips change.", sections: [section] };
  return makeResponse(JSON.stringify(reply));
}

it.skipIf(!url)(
  "explains a pull request too large for one request",
  async () => {
    const journey = await openLargeJourney();
    const { inputs, fetch, request, drain, countCharges } = journey;
    const { parts = 1 } = inputs;
    expect(parts).toBeGreaterThan(1);
    const packets: string[] = [];
    fetch.mockImplementation(async (address, init) => {
      if (address === COUNT_URL) {
        return makeCount(700);
      }
      const { input } = JSON.parse(z.string().parse(init?.body));
      packets.push(input);
      return input.startsWith(JOIN_PROMPT) ? answerJoin() : makeResponse();
    });

    const { id } = await request();
    expect(await drain()).toEqual([id]);

    const counts = fetch.mock.calls.filter(
      ([address]) => address === COUNT_URL,
    );
    expect(counts).toHaveLength(parts);
    expect(packets).toHaveLength(parts + 1);
    expect(packets.at(-1)?.startsWith(JOIN_PROMPT)).toBe(true);
    for (const { path } of added) {
      const showing = packets.filter((text) => text.includes(`+++ b/${path}`));
      expect(showing.length).toBeGreaterThan(0);
    }
    expect(await countCharges()).toBe(parts + 1);
    const [stored] = await journey.readAnswers();
    expect(stored).toMatchObject({
      answer: { headline: "Trips change.", sections: [{ title: "Trips" }] },
    });
    expect(await journey.status(id)).toMatchObject({ state: "completed" });
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "leaves a request in parts to a worker that knows them",
  async () => {
    const { request, drain, status } = await openLargeJourney();
    const { id } = await request();

    expect(await drain([QueueTasks.EXPLANATION])).toEqual([]);
    expect(await status(id)).toMatchObject({ state: "waiting" });

    // A second click moves the job up and must not rename it.
    await request();
    expect(await drain([QueueTasks.EXPLANATION])).toEqual([]);
    expect(await drain()).toEqual([id]);
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "leaves one that names a file unread to a worker that can",
  async () => {
    const [first, second] = added;
    const lines = [...(first?.lines ?? []), ...(second?.lines ?? [])];
    const journey = await openLargeJourney([{ path: "src/huge.ts", lines }]);
    expect(journey.inputs.parts).toBe(1);
    const { id } = await journey.request();

    expect(await journey.drain([QueueTasks.EXPLANATION])).toEqual([]);
    expect(await journey.drain()).toEqual([id]);

    expect(await journey.countCharges()).toBe(1);
    const [stored] = await journey.readAnswers();
    expect(stored).toMatchObject({
      answer: { shortened: expect.arrayContaining(["src/huge.ts"]) },
    });
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "leaves one request the previous release has no room for to a worker that can",
  async () => {
    const journey = await openLargeJourney(added.slice(0, 1));
    expect(journey.inputs.parts).toBeUndefined();
    const { id } = await journey.request();

    expect(await journey.drain([QueueTasks.EXPLANATION])).toEqual([]);
    expect(await journey.drain()).toEqual([id]);

    expect(await journey.countCharges()).toBe(1);
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "asks for the longer limit when it comes with its brief",
  async () => {
    const journey = await openLargeJourney();
    await journey.setMode(ExplanationModes.AUTOMATIC);
    const { extendTo } = await journey.explainNow();
    expect(extendTo.mock.calls).toEqual([[SPLIT_EXPLANATION_TIMEOUT_MS]]);
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "charges nothing when one part is over the provider's own count",
  async () => {
    const { fetch, request, drain, countCharges, readFailure } =
      await openLargeJourney();
    fetch
      .mockResolvedValueOnce(makeCount(700))
      .mockResolvedValueOnce(makeCount(EXPLANATION_INPUT_TOKENS + 1));

    const { id } = await request();
    expect(await drain()).toEqual([id]);

    expect(fetch.mock.calls.every(([address]) => address === COUNT_URL)).toBe(
      true,
    );
    expect(await countCharges()).toBe(0);
    expect(await readFailure(id)).toBe("input-limit");
  },
  TIMEOUT_MS,
);

it.skipIf(!url).each([
  ["gives no access", false],
  ["cannot find the pull request", true],
])(
  "keeps the answer of a part while a check for another %s",
  async (_case, opens) => {
    const journey = await openLargeJourney();
    const { inputs, fetch, authorize, request, drain, countCharges } = journey;
    const { parts = 1 } = inputs;
    const github = await authorize(undefined, false);
    expect.assert(github);
    let asked = 0;
    const reading = Promise.withResolvers<void>();
    const refused = Promise.withResolvers<void>();
    const reader: typeof github = {
      ...github,
      async fetchRepoFile(file) {
        // The files read before the first call are the product's own words.
        if (asked > 0) {
          reading.resolve();
          await refused.promise;
        }
        return github.fetchRepoFile(file);
      },
    };
    let failsNext = false;
    const readUnchecked = vi.fn(async () => UNAVAILABLE);
    authorize.mockImplementation(async () => {
      if (failsNext) {
        failsNext = false;
        if (!opens) {
          refused.resolve();
          return undefined;
        }
        return {
          ...github,
          async fetchPullRequest() {
            refused.resolve();
            await setTimeout(CHECK_MS);
            return UNAVAILABLE;
          },
          fetchRepoFile: readUnchecked,
        };
      }
      await setTimeout(CHECK_MS);
      return reader;
    });
    fetch.mockImplementation(async (address, init) => {
      if (address === COUNT_URL) {
        return makeCount(700);
      }
      asked += 1;
      const { input } = JSON.parse(z.string().parse(init?.body));
      if (input.startsWith(JOIN_PROMPT)) {
        return answerJoin();
      }
      if (asked === 2) {
        await reading.promise;
        failsNext = true;
      }
      return makeResponse();
    });

    await request();
    await drain();

    expect(readUnchecked).not.toHaveBeenCalled();
    expect(asked).toBe(parts + 1);
    expect(await countCharges()).toBe(parts + 1);
    expect(await journey.readAnswers()).toHaveLength(1);
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "stops before joining when the installation loses the repository",
  async () => {
    const journey = await openJourney(url, undefined, true, added);
    const { fetch, membership, request, drain, inputs } = journey;
    let calls = 0;
    fetch.mockImplementation(async (address) => {
      if (address === COUNT_URL) {
        return makeCount(700);
      }
      calls += 1;
      membership.mockReturnValue(false);
      return makeResponse();
    });

    await request();
    await drain();

    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(inputs.parts!);
    expect(await journey.readAnswers()).toHaveLength(0);
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "charges nothing when counting uses up the time for the whole explanation",
  async () => {
    const { fetch, request, drain, countCharges } = await openLargeJourney();
    const now = Date.now;
    fetch.mockImplementation(async (address) => {
      if (address === COUNT_URL) {
        vi.spyOn(Date, "now").mockImplementation(
          () => now() + SPLIT_EXPLANATION_TIMEOUT_MS,
        );
        return makeCount(700);
      }
      return makeResponse();
    });
    await request();
    try {
      await drain();
    } finally {
      vi.restoreAllMocks();
    }
    expect(await countCharges()).toBe(0);
    expect(fetch.mock.calls.every(([address]) => address === COUNT_URL)).toBe(
      true,
    );
  },
  TIMEOUT_MS,
);

it.skipIf(!url).each(["off", "remove", "logout", "revision"])(
  "sends no further files for counting after %s",
  async (change) => {
    const journey = await openLargeJourney();
    const { handle, fetch, requestFresh, drain, countCharges } = journey;
    await setTestSettingValue(handle, InstanceConfigKeys.DETAIL_CONCURRENCY, 1);
    const requested = await requestFresh();
    expect.assert(requested.ok);
    fetch.mockImplementationOnce(async () => {
      if (change === "off") {
        await journey.setMode(ExplanationModes.OFF);
      } else if (change === "remove") {
        await createConnectionStore(handle).remove("openai");
      } else if (change === "logout") {
        await journey.endSessions();
      } else {
        await setTestSettingValue(
          handle,
          InstanceConfigKeys.DETAIL_CONCURRENCY,
          2,
        );
      }
      return makeCount(700);
    });

    await drain();

    expect(fetch.mock.calls.map(([address]) => address)).toEqual([COUNT_URL]);
    expect(fetch.mock.calls[0]?.[1]?.body).toContain("+++ b/src/booking.ts");
    expect(fetch.mock.calls[0]?.[1]?.body).not.toContain("+++ b/src/refund.ts");
    expect(await countCharges()).toBe(0);
    expect(await journey.readAnswers()).toEqual([]);
  },
  TIMEOUT_MS,
);

it.skipIf(!url)(
  "rechecks a single count before retrying without reasoning",
  async () => {
    const journey = await openJourney(url);
    const { fetch, handle, request, drain, countCharges } = journey;
    await request();
    fetch.mockImplementationOnce(async () => {
      await createConnectionStore(handle).remove("openai");
      return new Response("reasoning.effort", { status: 400 });
    });
    await drain();
    expect(fetch.mock.calls.map(([address]) => address)).toEqual([COUNT_URL]);
    expect(fetch.mock.calls[0]?.[1]?.body).toContain("reasoning");
    expect(await countCharges()).toBe(0);
  },
);
