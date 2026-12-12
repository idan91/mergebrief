// GET /api/spend over PGlite: the Instance's started runs today against the
// daily cap, for its Operators only.
import { ApiErrorCodes } from "contract";
import {
  createGenerationProjection,
  createIngestRoutines,
  type KeyProvider,
  type TenantContext,
  utcDayBounds,
} from "persistence";
import { claimTestRun, setTestDailyCap } from "persistence/testing";
import { AccessLevels, DailyCaps, PrStates, type Mutable } from "types";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp, type AppDeps } from "../src/index";
import { testLogger } from "./logging";
import {
  INSTALLATION_ID,
  REVIEWER_ID,
  SECRET,
  brandInstallationId,
  brandRepoId,
  buildAuthDeps,
  createKeyProvider,
} from "./fixtures";
import { UNUSED_INSTALLATION_DEPS } from "./reviewer-github";
import { seedApiToken, seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const PATH = "/api/spend";
const DAILY_CAP = 50;
const DEFAULT_DAILY_CAP = 300;
const MS_PER_DAY = 86_400_000;
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);

const CTX: TenantContext = {
  installationId: brandInstallationId(BigInt(INSTALLATION_ID)),
};

interface AppOptions {
  readonly operatorIds?: ReadonlySet<bigint>;
  readonly cap?: number | null;
}

describe("GET /api/spend", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;

  beforeEach(() => {
    kp = createKeyProvider();
  });

  async function buildApp(options: AppOptions): Promise<ApiApp> {
    const deps: Mutable<AppDeps> = {
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildAuthDeps(kp),
      operatorIds: options.operatorIds ?? OPERATOR_IDS,
      ...UNUSED_INSTALLATION_DEPS,
    };
    if (options.cap !== undefined) {
      await setTestDailyCap(harness.handle, options.cap ?? DailyCaps.UNLIMITED);
    }
    return createApp(deps);
  }

  async function startRuns(count: number): Promise<string[]> {
    const triggered = await createIngestRoutines(
      harness.handle,
      CTX,
    ).triggerGeneration({
      pullRequest: {
        repoId: brandRepoId(1n),
        prNumber: 1,
        state: PrStates.OPEN,
      },
      headSha: "h1",
      debounceSeconds: 0,
    });
    const projection = createGenerationProjection(harness.handle, CTX);
    const target = {
      pullRequestId: triggered.pullRequest.id,
      kind: "brief",
      headSha: "h1",
      baselineSha: null,
    } as const;
    const runIds: string[] = [];
    for (let run = 0; run < count; run += 1) {
      runIds.push(await claimTestRun(projection, target, { leaseMs: 0 }));
    }
    return runIds;
  }

  async function claimMoreUnits(runId: string, units: number): Promise<void> {
    const projection = createGenerationProjection(harness.handle, CTX);
    const day = utcDayBounds(new Date());
    await projection.claimUnits({ runId, units, from: day.from, to: day.to });
  }

  async function readAsCookie(app: ApiApp): Promise<Response> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return app.request(PATH, {
      headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
    });
  }

  it("answers an Operator today's started runs against the cap", async () => {
    await startRuns(2);

    const res = await readAsCookie(await buildApp({ cap: DAILY_CAP }));

    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body: unknown = await res.json();
    expect(body).toMatchObject({ startedRuns: 2, cap: DAILY_CAP });
  });

  it("counts a large run's units and names the large runs apart", async () => {
    const [large] = await startRuns(2);
    if (large === undefined) {
      throw new Error("expected a run");
    }
    await claimMoreUnits(large, 4);

    const res = await readAsCookie(await buildApp({ cap: DAILY_CAP }));

    const body: unknown = await res.json();
    expect(body).toMatchObject({
      startedRuns: 6,
      largeRuns: { runs: 1, units: 5 },
    });
  });

  it("leaves the large runs out on a day with none", async () => {
    await startRuns(1);

    const res = await readAsCookie(await buildApp({ cap: DAILY_CAP }));

    const body: unknown = await res.json();
    expect(body).not.toHaveProperty("largeRuns");
  });

  it("names the UTC day the count covers and when it resets", async () => {
    const res = await readAsCookie(await buildApp({ cap: DAILY_CAP }));
    const { dayStartedAt, resetsAt } = (await res.json()) as {
      dayStartedAt: string;
      resetsAt: string;
    };
    const start = new Date(dayStartedAt);

    expect(start.toISOString()).toBe(dayStartedAt);
    expect(start.getUTCHours()).toBe(0);
    const dayLength = new Date(resetsAt).getTime() - start.getTime();
    expect(dayLength).toBe(MS_PER_DAY);
  });

  it("leaves the cap out on an uncapped Instance", async () => {
    const res = await readAsCookie(await buildApp({ cap: null }));

    expect(await res.json()).not.toHaveProperty("cap");
  });

  it("reads a cap saved after the app started, with no restart", async () => {
    const app = await buildApp({ cap: DAILY_CAP });
    await readAsCookie(app);

    await setTestDailyCap(harness.handle, 7);

    expect(await (await readAsCookie(app)).json()).toMatchObject({ cap: 7 });
  });

  it("reports the default cap of 300 when no cap is saved", async () => {
    const res = await readAsCookie(await buildApp({}));

    expect(await res.json()).toMatchObject({ cap: DEFAULT_DAILY_CAP });
  });

  it("answers an Operator on an API token", async () => {
    const token = await seedApiToken(harness.handle, kp, AccessLevels.READ);

    const res = await (
      await buildApp({})
    ).request(PATH, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
  });

  it("refuses a viewer the config does not list with 403 operator-only", async () => {
    const app = await buildApp({ operatorIds: new Set([9919n]) });
    const res = await readAsCookie(app);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      code: ApiErrorCodes.OPERATOR_ONLY,
    });
  });

  it("answers 401 without a session", async () => {
    const res = await (await buildApp({})).request(PATH);

    expect(res.status).toBe(401);
  });
});
