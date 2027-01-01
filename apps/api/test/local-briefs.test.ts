// `/api/local-briefs`: the dev file surface behind the session layer. Each
// read answers its file or a curated code, and with no directory configured,
// production included, every path answers exactly as an unmounted one.
import { join } from "node:path";
import type { KeyProvider } from "persistence";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { createApp, type ApiApp } from "../src/index";
import { MAX_BRIEF_ID_LENGTH } from "../src/routes/local-briefs/consts";
import { buildAuthDeps, createKeyProvider } from "./fixtures";
import {
  DELTA_ID,
  FIRST_SHA,
  REVIEW_COMMENTS,
  SECOND_ID,
  SECOND_SHA,
  buildDeltaRecordJson,
  buildMarksJson,
  buildRevisionChangesJson,
  buildStoredBriefJson,
  makeOutDir,
  makeUnreadableArtifact,
  removeOutDirs,
  writeArtifacts,
} from "./local-briefs-fixtures";
import { testLogger } from "./logging";
import { UNUSED_INSTALLATION_DEPS } from "./reviewer-github";
import { seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const COOKIE_NAME = "__Host-mergebrief_session";
const LIST_PATH = "/api/local-briefs";
const UNMOUNTED_PATH = "/api/no-such-surface";

function buildIdPaths(id: string): string[] {
  const base = `${LIST_PATH}/${id}`;
  return [
    base,
    `${base}/diffs`,
    `${base}/comparison-marks`,
    `${base}/revision-narrative`,
  ];
}

const ALL_PATHS = [LIST_PATH, ...buildIdPaths(SECOND_ID)];

/** One expected answer per path, so a diff names the path that differs. */
function buildAnswerPerPath(
  paths: readonly string[],
  answer: unknown,
): Record<string, unknown> {
  return Object.fromEntries(paths.map((path) => [path, answer]));
}

const ARTIFACTS: Readonly<Record<string, string>> = {
  [`${SECOND_ID}.brief.json`]: buildStoredBriefJson(SECOND_SHA, 2, "Second"),
  [`${SECOND_ID}.comments.json`]: JSON.stringify(REVIEW_COMMENTS),
  [`${SECOND_ID}.diffs.json`]: JSON.stringify([{ file: "a.ts", patch: "+" }]),
  [`${SECOND_ID}.revchanges.json`]: buildRevisionChangesJson(
    FIRST_SHA,
    SECOND_SHA,
  ),
  [`${SECOND_ID}.comparison.json`]: buildMarksJson(
    FIRST_SHA,
    SECOND_SHA,
    "checkpoint",
    null,
  ),
  [`${SECOND_ID}.revision-narrative.json`]: JSON.stringify({ summary: "n" }),
};

describe("/api/local-briefs", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let dir: string;

  beforeEach(async () => {
    kp = createKeyProvider();
    dir = await makeOutDir();
  });

  afterEach(async () => {
    await removeOutDirs();
  });

  function buildApp(localBriefsDir: string | undefined): ApiApp {
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: "test-webhook-secret",
      auth: buildAuthDeps(kp),
      localBriefsDir,
      ...UNUSED_INSTALLATION_DEPS,
    });
  }

  async function readSignedIn(app: ApiApp, path: string): Promise<Response> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return app.request(path, {
      headers: { Cookie: `${COOKIE_NAME}=${cookie}` },
    });
  }

  async function readUnmounted(app: ApiApp): Promise<string> {
    const unmounted = await app.request(UNMOUNTED_PATH);
    expect(unmounted.status).toBe(404);
    return unmounted.text();
  }

  describe("with a directory configured", () => {
    it("lists the directory's Briefs, no-store", async () => {
      await writeArtifacts(dir, ARTIFACTS);
      const app = buildApp(dir);

      const first = await readSignedIn(app, LIST_PATH);
      expect(first.status).toBe(200);
      expect(first.headers.get("cache-control")).toBe("no-store");
      expect(await first.json()).toEqual([
        expect.objectContaining({
          id: SECOND_ID,
          artifactKind: "brief",
          comparisons: {
            previousBrief: {
              marksId: SECOND_ID,
              baselineSha: FIRST_SHA,
              baselineIndex: 1,
            },
            lastReview: {
              marksId: SECOND_ID,
              baselineSha: FIRST_SHA,
              baselineIndex: null,
            },
          },
        }),
      ]);
    });

    it("lists a Brief written after the first listing", async () => {
      const app = buildApp(dir);
      const before = await readSignedIn(app, LIST_PATH);
      expect(await before.json()).toEqual([]);

      await writeArtifacts(dir, ARTIFACTS);

      const after = await readSignedIn(app, LIST_PATH);
      expect(await after.json()).toEqual([
        expect.objectContaining({ id: SECOND_ID }),
      ]);
    });

    it.each([
      ["deltaUnchanged" as const, { deltaUnchanged: true }],
      ["deltaSkipped" as const, { deltaSkipped: true }],
    ])("carries a %s record onto the last review", async (kind, flag) => {
      await writeArtifacts(dir, {
        ...ARTIFACTS,
        [`${DELTA_ID}.delta.json`]: buildDeltaRecordJson(
          kind,
          FIRST_SHA,
          SECOND_SHA,
        ),
      });
      const app = buildApp(dir);

      const res = await readSignedIn(app, LIST_PATH);

      const rows: unknown = await res.json();
      expect(rows).toEqual([
        expect.objectContaining({
          id: SECOND_ID,
          comparisons: expect.objectContaining({
            lastReview: {
              marksId: SECOND_ID,
              baselineSha: FIRST_SHA,
              baselineIndex: null,
              ...flag,
            },
          }),
        }),
      ]);
    });

    it("serves a Brief with its comments in the envelope", async () => {
      await writeArtifacts(dir, ARTIFACTS);
      const app = buildApp(dir);

      const res = await readSignedIn(app, `${LIST_PATH}/${SECOND_ID}`);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({
        artifactKind: "brief",
        body: JSON.parse(ARTIFACTS[`${SECOND_ID}.brief.json`] ?? ""),
        reviewComments: REVIEW_COMMENTS,
      });
    });

    it.each([
      ["diffs", ".diffs.json"],
      ["comparison-marks", ".comparison.json"],
      ["revision-narrative", ".revision-narrative.json"],
    ])("serves the %s sidecar byte for byte", async (segment, suffix) => {
      await writeArtifacts(dir, ARTIFACTS);
      const app = buildApp(dir);

      const res = await readSignedIn(
        app,
        `${LIST_PATH}/${SECOND_ID}/${segment}`,
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.text()).toBe(ARTIFACTS[`${SECOND_ID}${suffix}`]);
    });

    it("refuses every path without a session", async () => {
      const app = buildApp(dir);

      const answers: Record<string, unknown> = {};
      for (const path of ALL_PATHS) {
        const res = await app.request(path);
        answers[path] = { status: res.status, body: await res.json() };
      }

      const refused = {
        status: 401,
        body: { error: "signed out", code: "signed-out" },
      };
      expect(answers).toEqual(buildAnswerPerPath(ALL_PATHS, refused));
    });

    it("answers every id path artifact-unreadable for an unreadable file", async () => {
      await Promise.all(
        Object.keys(ARTIFACTS).map((name) => makeUnreadableArtifact(dir, name)),
      );
      const app = buildApp(dir);

      const idPaths = buildIdPaths(SECOND_ID);
      const answers: Record<string, unknown> = {};
      for (const path of idPaths) {
        const res = await readSignedIn(app, path);
        const body = await res.text();
        answers[path] = {
          status: res.status,
          cacheControl: res.headers.get("cache-control"),
          body: JSON.parse(body),
          leaksDir: body.includes(dir),
        };
      }

      const unreadable = {
        status: 500,
        cacheControl: "no-store",
        body: { error: "artifact unreadable", code: "artifact-unreadable" },
        leaksDir: false,
      };
      expect(answers).toEqual(buildAnswerPerPath(idPaths, unreadable));
    });

    it("answers the list artifact-unreadable for a directory it cannot read", async () => {
      await writeArtifacts(dir, { "not-a-dir": "" });
      const app = buildApp(join(dir, "not-a-dir"));

      const res = await readSignedIn(app, LIST_PATH);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "artifact unreadable",
        code: "artifact-unreadable",
      });
    });

    it("refuses an id outside the charset without echoing it", async () => {
      const app = buildApp(dir);

      const res = await readSignedIn(app, `${LIST_PATH}/bad%20id%2Fpasswd`);
      expect(res.status).toBe(400);
      const body = await res.text();
      expect(JSON.parse(body)).toEqual({
        error: "invalid request",
        code: "invalid-request",
      });
      expect(body).not.toContain("passwd");
    });

    it("refuses an id past the filename cap on every id path", async () => {
      const app = buildApp(dir);
      const overlong = "a".repeat(MAX_BRIEF_ID_LENGTH + 1);

      for (const path of buildIdPaths(overlong)) {
        const res = await readSignedIn(app, path);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
          error: "invalid request",
          code: "invalid-request",
        });
      }
    });

    it("reads an id at the filename cap as absent on every id path", async () => {
      expect(MAX_BRIEF_ID_LENGTH).toBe(231);
      const app = buildApp(dir);
      const longest = "a".repeat(MAX_BRIEF_ID_LENGTH);

      for (const path of buildIdPaths(longest)) {
        const res = await readSignedIn(app, path);
        expect(res.status).toBe(404);
        expect(await res.json()).toEqual({
          error: "not found",
          code: "not-found",
        });
      }
    });
  });

  describe("with no directory configured", () => {
    it("answers every path as an unmounted path", async () => {
      await writeArtifacts(dir, ARTIFACTS);
      const app = buildApp(undefined);
      const unmounted = await readUnmounted(app);

      const answers: Record<string, unknown> = {};
      for (const path of ALL_PATHS) {
        const anonymous = await app.request(path);
        const signedIn = await readSignedIn(app, path);
        answers[path] = {
          anonymous: { status: anonymous.status, body: await anonymous.text() },
          signedIn: {
            status: signedIn.status,
            version: signedIn.headers.get("mergebrief-version"),
            body: await signedIn.text(),
          },
        };
      }

      const absent = {
        anonymous: { status: 404, body: unmounted },
        signedIn: { status: 404, version: null, body: unmounted },
      };
      expect(answers).toEqual(buildAnswerPerPath(ALL_PATHS, absent));
    });

    it("stays absent in production whatever MERGEBRIEF_OUT_DIR says", async () => {
      await writeArtifacts(dir, ARTIFACTS);
      const config = loadConfig({
        PUBLIC_BASE_URL: "https://app.example.test",
        MERGEBRIEF_OUT_DIR: dir,
        MERGEBRIEF_RUNTIME: "compose-worker",
      });
      if (!config.ok) {
        throw new Error("expected a valid config");
      }
      const app = buildApp(config.value.localBriefsDir);
      const unmounted = await readUnmounted(app);

      const res = await readSignedIn(app, LIST_PATH);
      expect(res.status).toBe(404);
      expect(await res.text()).toBe(unmounted);
    });
  });
});
