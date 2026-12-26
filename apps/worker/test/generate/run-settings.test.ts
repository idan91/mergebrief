// One settings reading per run: taken at the claim, kept to the run's end,
// its revision recorded on the run's attempt row and on the brief it writes.
import type { GenerateRequest, Generator, GeneratorConfig } from "generators";
import { GENERATOR_SETTING_KEY } from "generators/generator-settings";
import { DEFAULT_LINK_FETCH } from "generators/link-fetch";
import {
  createArtifactStore,
  createInstanceSettingsReader,
  createInstanceSettingsStore,
  createTenantRepository,
  type PullRequestRowId,
} from "persistence";
import { setTestSettingValue } from "persistence/testing";
import type { Effort } from "types/generator-config";
import { describe, expect, it } from "vitest";
import type { z } from "zod/v4";
import {
  BASE,
  captureLogger,
  ctx,
  harness,
  HEAD_1,
  HEAD_2,
  makeConnectionError,
  makeGitHub,
  makeReviewerId,
  makeTask,
  PR_REF,
  setUpHarness,
  stubConnectionSource,
  stubGenerator,
  stubRunSettingsSource,
  trigger,
  type StubRunSettingsSource,
} from "./helpers";
import { seedInstanceSettings } from "../../src/first-boot";
import { createRateLimitGates } from "../../src/rate-limit-gate";
import { createRunSettingsSource } from "../../src/run-settings";
import type {
  RunSettings,
  RunSettingsSource,
} from "../../src/run-settings/types";

setUpHarness();

const READ_REVISION = 7n;
const LATER_REVISION = 8n;

/** Every attempt row's settings revision, oldest first, as stored text. */
async function listAttemptRevisions(): Promise<unknown[]> {
  const rows = await harness.raw(
    "select settings_revision::text as revision from generation_attempt order by started_at",
  );
  return rows.map((row) => row["revision"]);
}

async function readBriefRevision(
  pullRequestId: PullRequestRowId,
  headSha: string,
): Promise<bigint | null | undefined> {
  const store = createArtifactStore(harness.handle, ctx);
  const brief = await store.briefs.get(pullRequestId, BASE, headSha);
  return brief?.settingsRevision;
}

/** A reviewer's checkpoint, so a run over the head owes that reviewer a delta. */
async function submitCheckpoint(
  pullRequestId: PullRequestRowId,
  lastSubmittedSha: string,
): Promise<void> {
  const repository = createTenantRepository(harness.handle, ctx);
  await repository.checkpoints.upsertOnSubmit({
    pullRequestId,
    reviewerId: makeReviewerId(100n),
    lastSubmittedSha,
    submittedAt: new Date(),
  });
}

/** `inner`, running `onCall` as each labelled call arrives. */
function interceptCalls(
  inner: Generator,
  onCall: (label: string) => void,
): Generator {
  return {
    async generate<S extends z.ZodType>(
      req: GenerateRequest<S>,
    ): Promise<z.infer<S>> {
      onCall(req.label);
      return inner.generate(req);
    },
    origin: (effort: Effort) => inner.origin(effort),
  };
}

/** `source`, its settings moving to `later` as soon as a run has taken its reading. */
function moveAfterRead(
  source: StubRunSettingsSource,
  later: Partial<RunSettings>,
): RunSettingsSource {
  return {
    async read() {
      const reading = await source.read();
      source.set(later);
      return reading;
    },
    current: () => source.current(),
  };
}

const READ_MODEL = "claude-sonnet-5-5";
const SAVED_MODEL = "claude-opus-5-5";

/** A stub generator that stamps what it writes with `config`'s provider and model. */
function stubStampedGenerator(config: GeneratorConfig): Generator {
  const inner = stubGenerator();
  return {
    generate: (req) => inner.generate(req),
    origin: (effort: Effort) => ({
      provider: config.provider,
      model: config.model ?? "no-model",
      effort,
    }),
  };
}

interface StoredSettingsSource {
  readonly source: RunSettingsSource;
  /** Every block a generator was built for, oldest first. */
  readonly builds: GeneratorConfig[];
}

/** The real source over the harness's settings store, after the first boot of a file naming `READ_MODEL`. */
async function openStoredSettingsSource(): Promise<StoredSettingsSource> {
  const log = captureLogger().logger;
  const fileGenerator: GeneratorConfig = {
    provider: "anthropic",
    model: READ_MODEL,
  };
  await seedInstanceSettings(
    harness.handle,
    {
      fileSettingValues: { maxGenerationsPerDay: null, debounceSeconds: null },
      generator: fileGenerator,
      linkFetch: DEFAULT_LINK_FETCH,
    },
    log,
  );
  const builds: GeneratorConfig[] = [];
  const store = createInstanceSettingsStore(harness.handle);
  const source = createRunSettingsSource({
    reader: createInstanceSettingsReader(store),
    fileGenerator,
    buildGenerator: (config) => {
      builds.push(config);
      return Promise.resolve({ ok: true, value: stubStampedGenerator(config) });
    },
    connections: stubConnectionSource(),
    envSecrets: [],
    rateLimits: createRateLimitGates(log),
    log,
  });
  return { source, builds };
}

/** `source`, with `SAVED_MODEL` saved as soon as the first run has taken its reading. */
function saveModelAfterFirstRead(source: RunSettingsSource): RunSettingsSource {
  let saved = false;
  return {
    async read() {
      const reading = await source.read();
      if (!saved) {
        saved = true;
        await setTestSettingValue(harness.handle, GENERATOR_SETTING_KEY, {
          provider: "anthropic",
          model: SAVED_MODEL,
        });
      }
      return reading;
    },
    current: () => source.current(),
  };
}

describe("a run's settings reading", () => {
  it("is recorded on the run's attempt row and on the brief it writes", async () => {
    const { pr, payload } = await trigger(HEAD_1);

    await makeTask({ settingsRevision: READ_REVISION })(payload);

    expect(await listAttemptRevisions()).toEqual(["7"]);
    expect(await readBriefRevision(pr.id, HEAD_1)).toBe(READ_REVISION);
  });

  it("stays the run's own when the settings change after its claim", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    await submitCheckpoint(pr.id, BASE);
    const read = stubGenerator();
    const saved = stubGenerator();
    const source = stubRunSettingsSource({
      revision: READ_REVISION,
      generator: read,
      effort: "low",
    });
    const runSettings = moveAfterRead(source, {
      revision: LATER_REVISION,
      generator: saved,
      effort: "high",
      forceMultiCall: true,
    });

    await makeTask({ runSettings })(payload);

    expect(read.calls).toEqual(["brief", "delta"]);
    expect(saved.calls).toEqual([]);
    expect(await listAttemptRevisions()).toEqual(["7"]);
    const store = createArtifactStore(harness.handle, ctx);
    const brief = await store.briefs.get(pr.id, BASE, HEAD_1);
    expect(brief?.settingsRevision).toBe(READ_REVISION);
    expect(brief?.effort).toBe("low");
    const delta = await store.deltas.get(pr.id, BASE, HEAD_1);
    expect(delta?.effort).toBe("low");
  });

  it("is taken again by a retry", async () => {
    const { pr, payload } = await trigger(HEAD_1);
    const retried = stubGenerator();
    const failing = interceptCalls(stubGenerator(), () => {
      throw makeConnectionError();
    });
    const runSettings = stubRunSettingsSource({
      revision: READ_REVISION,
      generator: failing,
    });
    const task = makeTask({ runSettings });
    await expect(task(payload)).rejects.toThrow("Connection error");

    runSettings.set({ revision: LATER_REVISION, generator: retried });
    await task(payload);

    expect(retried.calls).toEqual(["brief"]);
    expect(await listAttemptRevisions()).toEqual(["7", "8"]);
    expect(await readBriefRevision(pr.id, HEAD_1)).toBe(LATER_REVISION);
  });

  it("is recorded on a stored-brief run's charged attempt row", async () => {
    const first = await trigger(HEAD_1);
    const github = makeGitHub(HEAD_1);
    await makeTask({ github, settingsRevision: READ_REVISION })(first.payload);
    github.updatePullRequest(PR_REF, { headSha: HEAD_2 });
    const second = await trigger(HEAD_2);
    await makeTask({ github, settingsRevision: READ_REVISION })(second.payload);
    await submitCheckpoint(second.pr.id, HEAD_1);
    const generator = stubGenerator();

    await makeTask({ generator, github, settingsRevision: LATER_REVISION })(
      second.payload,
    );

    expect(generator.calls).toEqual(["delta"]);
    expect(await listAttemptRevisions()).toEqual(["7", "7", "8"]);
    expect(await readBriefRevision(second.pr.id, HEAD_2)).toBe(READ_REVISION);
  });

  it("generates the next run on a model saved mid-run, not the run in flight", async () => {
    const stored = await openStoredSettingsSource();
    const runSettings = saveModelAfterFirstRead(stored.source);
    const github = makeGitHub(HEAD_1);
    const first = await trigger(HEAD_1);

    await makeTask({ github, runSettings })(first.payload);
    github.updatePullRequest(PR_REF, { headSha: HEAD_2 });
    const second = await trigger(HEAD_2);
    await makeTask({ github, runSettings })(second.payload);

    const store = createArtifactStore(harness.handle, ctx);
    const inFlight = await store.briefs.get(first.pr.id, BASE, HEAD_1);
    const next = await store.briefs.get(second.pr.id, BASE, HEAD_2);
    expect(inFlight?.model).toBe(READ_MODEL);
    expect(next?.model).toBe(SAVED_MODEL);
    expect(stored.builds).toEqual([
      { provider: "anthropic", model: READ_MODEL },
      { provider: "anthropic", model: SAVED_MODEL },
    ]);
  });
});
