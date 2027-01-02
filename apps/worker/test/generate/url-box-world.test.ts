import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import {
  createArtifactStore,
  createTenantRepository,
  createGenerationProjection,
  parseScopeContext,
} from "persistence";
import { GenerationStatuses, type GenerationStatus } from "types/generations";
import { PrStates } from "types/pull-requests";
import type { z } from "zod/v4";
import {
  GeneratorError,
  GeneratorErrorKinds,
  type GenerateRequest,
  type Generator,
} from "generators";
import type { ContextProvider, ContextQuery } from "brief-core";
import { CredentialKinds, FakeFailures, type FakeGitHub } from "github/testing";
import type { Effort } from "types/generator-config";
import {
  BASE,
  captureLogger,
  ctx,
  harness,
  HEAD_1,
  HEAD_2,
  listCommentCalls,
  makeGitHub,
  makeRepoId,
  makeTarget,
  makeTask,
  PR_REF,
  pushHeadAfterFirstRead,
  seedViewerGrant,
  setUpHarness,
  stubGenerator,
  trigger,
  VIEWER_TOKEN,
  type StubGenerator,
} from "./helpers";

setUpHarness();

/** A url-box PR with its pending row, and the job payload the enqueue door writes. */
async function seedUrlBoxJob() {
  const ownerCtx = parseScopeContext({ ownerUserId: 555 });
  const grantId = await seedViewerGrant();
  const pr = await createTenantRepository(
    harness.handle,
    ownerCtx,
  ).pullRequests.upsert({
    repoId: makeRepoId(7n),
    prNumber: 7,
    repoSlug: "acme/widget",
    state: PrStates.OPEN,
  });
  await createGenerationProjection(harness.handle, ownerCtx).upsertPending(
    makeTarget(pr, HEAD_1),
  );
  const payload = {
    owner_user_id: "555",
    grant_id: String(grantId),
    pull_request_id: String(pr.id),
    head_sha: HEAD_1,
  };
  return { ownerCtx, pr, payload };
}

function expectEveryReadOnViewerToken(github: FakeGitHub): void {
  const credentials = github.calls.map((call) => call.credential);
  expect(credentials).not.toHaveLength(0);
  expect(credentials).toEqual(
    credentials.map(() => ({
      kind: CredentialKinds.REVIEWER,
      token: VIEWER_TOKEN,
    })),
  );
}

async function catchRejection(run: Promise<void>): Promise<unknown> {
  try {
    await run;
  } catch (error) {
    return error;
  }
  return undefined;
}

/** The message, the stack, every cause down the chain and the error's own fields. */
function readThrownText(thrown: unknown): string {
  return inspect(thrown, { depth: null });
}

/** Every row of every table the app and the queue own, as JSON text. */
async function readEveryStoredRow(): Promise<string> {
  const tables = await harness.raw(
    "select table_schema, table_name from information_schema.tables where table_type = 'BASE TABLE' and table_schema in ('public', 'graphile_worker')",
  );
  const rows: unknown[] = [];
  for (const table of tables) {
    const name = `"${String(table["table_schema"])}"."${String(table["table_name"])}"`;
    rows.push(...(await harness.raw(`select * from ${name}`)));
  }
  return JSON.stringify(rows, (_key, value: unknown) =>
    typeof value === "bigint" ? String(value) : value,
  );
}

type UrlBoxRunArrangement = (
  github: FakeGitHub,
  generator: StubGenerator,
) => void;

const URL_BOX_RUN_OUTCOMES: [string, UrlBoxRunArrangement, GenerationStatus][] =
  [
    ["a run that succeeds", () => undefined, GenerationStatuses.SUCCEEDED],
    [
      "a transient PR read failure",
      (github) => github.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR),
      GenerationStatuses.FAILED,
    ],
    [
      "a PR GitHub no longer finds",
      (github) => github.failOn("fetchPullRequest", FakeFailures.NOT_FOUND),
      GenerationStatuses.FAILED,
    ],
    [
      "a model call that fails",
      (_github, generator) => {
        generator.failNextWith = new GeneratorError(
          GeneratorErrorKinds.REFUSAL,
          "declined",
        );
      },
      GenerationStatuses.FAILED,
    ],
  ];

describe("generate task, url-box world", () => {
  it("drains url-box jobs with owner scope and viewer reads, without Entries", async () => {
    const { ownerCtx, pr, payload } = await seedUrlBoxJob();
    const github = makeGitHub(HEAD_1);
    const task = makeTask({ github });

    await task(payload);

    // The credential path: every read rode the grant's viewer token, and the
    // installation binding was never asked for.
    expectEveryReadOnViewerToken(github);

    const brief = await createArtifactStore(
      harness.handle,
      ownerCtx,
    ).briefs.get(pr.id, BASE, HEAD_1);
    expect(brief).toBeDefined();
    expect(brief?.installationId).toBeNull();

    const row = await createGenerationProjection(harness.handle, ownerCtx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);

    // The viewer's token must never write to GitHub: no comment ops at all.
    expect(listCommentCalls(github)).toEqual([]);
    expect(
      (
        await createTenantRepository(
          harness.handle,
          ownerCtx,
        ).pullRequests.getById(pr.id)
      )?.entryCommentId,
    ).toBeNull();

    const audits = await harness.raw(
      "select installation_id, source, operation, target_type from audit_log",
    );
    expect(audits).toContainEqual({
      installation_id: null,
      source: "url",
      operation: "generate",
      target_type: "brief",
    });
    // The run stamps GitHub's updated_at from the read it made.
    const stamped = await createTenantRepository(
      harness.handle,
      ownerCtx,
    ).pullRequests.getById(pr.id);
    expect(stamped?.githubUpdatedAt).toEqual(new Date("2026-09-20T10:00:00Z"));
  });

  it("calls no model for a second job of a pasted head mid-run", async () => {
    const { ownerCtx, pr, payload } = await seedUrlBoxJob();
    const generator = stubGenerator();
    const second = stubGenerator();
    const runFirst = generator.generate;
    generator.generate = async (request) => {
      await makeTask({ github: makeGitHub(HEAD_1), generator: second })(
        payload,
      );
      return runFirst(request);
    };

    await makeTask({ github: makeGitHub(HEAD_1), generator })(payload);

    expect(generator.calls).toHaveLength(1);
    expect(second.calls).toEqual([]);
    const row = await createGenerationProjection(harness.handle, ownerCtx).get(
      makeTarget(pr, HEAD_1),
    );
    expect(row?.status).toBe(GenerationStatuses.SUCCEEDED);
  });

  it("queries the context providers main.ts injected with the PR's metadata", async () => {
    const ownerCtx = parseScopeContext({ ownerUserId: 555 });
    const grantId = await seedViewerGrant();
    const pr = await createTenantRepository(
      harness.handle,
      ownerCtx,
    ).pullRequests.upsert({
      repoId: makeRepoId(7n),
      prNumber: 7,
      repoSlug: "acme/widget",
      state: PrStates.OPEN,
    });
    const projection = createGenerationProjection(harness.handle, ownerCtx);
    await projection.upsertPending(makeTarget(pr, HEAD_1));
    const queries: ContextQuery[] = [];
    const provider: ContextProvider = {
      providerId: "url",
      fetch: async (query) => {
        queries.push(query);
        return { ok: true, value: [] };
      },
    };
    const github = makeGitHub(HEAD_1);
    github.updatePullRequest(PR_REF, {
      title: "Closes #41",
      headRef: "42-stub",
    });
    const task = makeTask({ github, buildContextProviders: () => [provider] });

    await task({
      owner_user_id: "555",
      grant_id: String(grantId),
      pull_request_id: String(pr.id),
      head_sha: HEAD_1,
    });

    expect(queries).toHaveLength(1);
    expect(queries[0]?.references).toMatchObject([
      { url: "https://github.com/acme/widget/issues/41", foundIn: "title" },
      { url: "https://github.com/acme/widget/issues/42", foundIn: "branch" },
    ]);
  });

  it("requeues the observed head when a url-box PR moves before draining", async () => {
    // No installation means no webhook: if this run only stood down, the
    // paste would end with no brief and nothing scheduled.
    const ownerCtx = parseScopeContext({ ownerUserId: 555 });
    const grantId = await seedViewerGrant();
    const pr = await createTenantRepository(
      harness.handle,
      ownerCtx,
    ).pullRequests.upsert({
      repoId: makeRepoId(7n),
      prNumber: 7,
      repoSlug: "acme/widget",
      state: PrStates.OPEN,
    });
    const projection = createGenerationProjection(harness.handle, ownerCtx);
    await projection.upsertPending(makeTarget(pr, HEAD_1));
    const generator = stubGenerator();
    const task = makeTask({ generator, github: makeGitHub(HEAD_2) });

    await task({
      owner_user_id: "555",
      grant_id: String(grantId),
      pull_request_id: String(pr.id),
      head_sha: HEAD_1,
    });

    expect(generator.calls).toEqual([]);
    expect((await projection.get(makeTarget(pr, HEAD_1)))?.status).toBe(
      GenerationStatuses.SUPERSEDED,
    );
    expect((await projection.get(makeTarget(pr, HEAD_2)))?.status).toBe(
      GenerationStatuses.PENDING,
    );
    const jobs = await harness.raw(
      "select payload from graphile_worker.jobs where task_identifier = 'generate'",
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.["payload"]).toMatchObject({
      owner_user_id: "555",
      grant_id: String(grantId),
      head_sha: HEAD_2,
    });
  });

  it("queues the successor from the read it already made, not a fresh one", async () => {
    // Every GitHub read after the abort fails. The follow-up must still queue
    // HEAD_2 off the read the watch already made, re-reading here would
    // finalize `superseded` with nothing scheduled, and no webhook exists to
    // bring the successor back.
    const ownerCtx = parseScopeContext({ ownerUserId: 555 });
    const grantId = await seedViewerGrant();
    const pr = await createTenantRepository(
      harness.handle,
      ownerCtx,
    ).pullRequests.upsert({
      repoId: makeRepoId(7n),
      prNumber: 7,
      repoSlug: "acme/widget",
      state: PrStates.OPEN,
    });
    const projection = createGenerationProjection(harness.handle, ownerCtx);
    await projection.upsertPending(makeTarget(pr, HEAD_1));
    const github = makeGitHub(HEAD_1);
    pushHeadAfterFirstRead(github, HEAD_2);
    const hangingGenerator: Generator = {
      async generate<S extends z.ZodType>(
        req: GenerateRequest<S>,
      ): Promise<z.infer<S>> {
        return new Promise<never>((_, reject) => {
          req.signal?.addEventListener("abort", () => {
            // From the abort on, GitHub is unreachable.
            github.failOn("fetchPullRequest", FakeFailures.SERVER_ERROR);
            reject(
              Object.assign(new Error("Request was aborted."), {
                name: "APIUserAbortError",
              }),
            );
          });
        });
      },
      origin: (effort: Effort) => ({
        provider: "stub",
        model: "stub-model",
        effort,
      }),
    };
    const task = makeTask({
      generator: hangingGenerator,
      github,
      headPollIntervalMs: 5,
    });

    await task({
      owner_user_id: "555",
      grant_id: String(grantId),
      pull_request_id: String(pr.id),
      head_sha: HEAD_1,
    });

    expect((await projection.get(makeTarget(pr, HEAD_1)))?.status).toBe(
      GenerationStatuses.SUPERSEDED,
    );
    expect((await projection.get(makeTarget(pr, HEAD_2)))?.status).toBe(
      GenerationStatuses.PENDING,
    );
    const jobs = await harness.raw(
      "select payload from graphile_worker.jobs where task_identifier = 'generate'",
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.["payload"]).toMatchObject({
      owner_user_id: "555",
      grant_id: String(grantId),
      head_sha: HEAD_2,
    });
  });

  it.each(URL_BOX_RUN_OUTCOMES)(
    "%s neither logs nor stores the viewer token",
    async (_outcome, arrange, status) => {
      const { payload } = await seedUrlBoxJob();
      const github = makeGitHub(HEAD_1);
      const generator = stubGenerator();
      arrange(github, generator);
      const { logger, readLines } = captureLogger({ LOG_LEVEL: "debug" });
      const task = makeTask({ github, generator, log: logger });

      const thrown = await catchRejection(task(payload));

      expectEveryReadOnViewerToken(github);
      expect(readThrownText(thrown)).not.toContain(VIEWER_TOKEN);
      const rows = await harness.raw("select status from generation");
      expect(rows).toEqual([{ status }]);
      const stored = await readEveryStoredRow();
      expect(stored).not.toContain(VIEWER_TOKEN);
      const lines = readLines();
      expect(lines).not.toHaveLength(0);
      const logged = JSON.stringify(lines);
      expect(logged).not.toContain(VIEWER_TOKEN);
    },
  );

  it("a url-box job cannot address an installation tenant's PR", async () => {
    // Installation world owns the row; a url-box payload naming its id must
    // drop (no artifacts, no projection transition).
    const { pr } = await trigger(HEAD_1);
    const payload = {
      owner_user_id: "555",
      grant_id: "31",
      pull_request_id: String(pr.id),
      head_sha: HEAD_1,
    };
    const generator = stubGenerator();
    const task = makeTask({ generator });

    await task(payload);

    expect(generator.calls).toEqual([]);
    const brief = await createArtifactStore(harness.handle, ctx).briefs.get(
      pr.id,
      BASE,
      HEAD_1,
    );
    expect(brief).toBeUndefined();
  });
});
