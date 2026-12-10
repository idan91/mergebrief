// One settings reading per run: taken at the claim, kept to the run's end,
// its revision recorded on the run's attempt row and on the brief it writes.
import type { Effort, GenerateRequest, Generator } from "generators";
import {
  createArtifactStore,
  createTenantRepository,
  type PullRequestRowId,
} from "persistence";
import { describe, expect, it } from "vitest";
import type { z } from "zod/v4";
import {
  BASE,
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
  stubGenerator,
  stubRunSettingsSource,
  trigger,
  type StubRunSettingsSource,
} from "./helpers";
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
});
