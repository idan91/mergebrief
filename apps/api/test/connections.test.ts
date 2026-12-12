// The Connections read over PGlite: what an Operator sees of each saved
// secret, who is refused, and that no answer carries a secret.
import { ApiErrorCodes, type ConnectionsView } from "contract";
import { makeFakeGitHub, type FakeGitHub } from "github/testing";
import { type KeyProvider } from "persistence";
import { seedConnection, type SeedConnectionInput } from "persistence/testing";
import { AccessLevels, ConnectionStates, ConnectionTypes } from "types";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import { testLogger } from "./logging";
import {
  KEY_REF,
  REVIEWER_ID,
  SAME_ORIGIN_HEADERS,
  SECRET,
  brandReviewerId,
  createKeyProvider,
} from "./fixtures";
import {
  buildFakeAuthDeps,
  buildFakeInstallationDeps,
} from "./reviewer-github";
import { seedApiToken, seedSignIn } from "./sign-in";
import { registerSharedPglite } from "./shared-pglite";

const ROOT = "/api/instance-settings/connections";
const OPERATOR_IDS: ReadonlySet<bigint> = new Set([BigInt(REVIEWER_ID)]);
const CARA = { id: 4100n, login: "cara" };
const ANTHROPIC_SECRET = "sk-ant-test-0123456789abcdefWXYZ";
const OPENAI_SECRET = "sk-test-0123456789abcdefghijQRST";
const SET_AT = new Date("2026-12-01T09:30:00.000Z");
const CHECKED_AT = new Date("2026-12-02T10:00:00.000Z");
const RETIRED_AT = new Date("2026-12-03T11:00:00.000Z");
const CHECK_ERROR = "401 invalid x-api-key";

describe("the Connections read", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let fake: FakeGitHub;

  beforeEach(() => {
    kp = createKeyProvider();
    fake = makeFakeGitHub();
  });

  function buildApp(): ApiApp {
    return createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildFakeAuthDeps(kp, fake),
      operatorIds: OPERATOR_IDS,
      ...buildFakeInstallationDeps(fake),
    });
  }

  function seed(
    input: Pick<SeedConnectionInput, "type" | "state"> &
      Partial<SeedConnectionInput>,
  ) {
    return seedConnection(harness.handle, {
      secret: ANTHROPIC_SECRET,
      keyProvider: kp,
      keyRef: KEY_REF,
      setAt: SET_AT,
      ...input,
    });
  }

  async function signInOperator(): Promise<string> {
    const { cookie } = await seedSignIn(harness.handle, kp);
    return cookie;
  }

  function read(app: ApiApp, cookie: string) {
    return app.request(ROOT, {
      headers: {
        ...SAME_ORIGIN_HEADERS,
        Cookie: `__Host-mergebrief_session=${cookie}`,
      },
    });
  }

  async function readView(cookie: string): Promise<ConnectionsView> {
    const res = await read(buildApp(), cookie);
    expect(res.status).toBe(200);
    return (await res.json()) as ConnectionsView;
  }

  async function readCode(res: Response): Promise<unknown> {
    const body: unknown = await res.json();
    if (typeof body !== "object" || body === null) {
      return undefined;
    }
    return "code" in body ? body.code : undefined;
  }

  describe("what an Operator reads", () => {
    it("answers an empty list when nothing is saved", async () => {
      const view = await readView(await signInOperator());

      expect(view).toEqual({ connections: [] });
    });

    it("answers a token in use with no owner read yet as pending", async () => {
      await seed({
        type: ConnectionTypes.GITHUB,
        state: ConnectionStates.ACTIVE,
        host: "https://api.github.com",
      });

      const view = await readView(await signInOperator());

      expect(view.connections.map((row) => row.state)).toEqual([
        ConnectionStates.PENDING,
      ]);
    });

    it("answers a token whose owner is known as active, naming no owner", async () => {
      await seed({
        type: ConnectionTypes.GITHUB,
        state: ConnectionStates.ACTIVE,
        host: "https://api.github.com",
        ownerId: brandReviewerId(4242n),
      });

      const view = await readView(await signInOperator());

      expect(view.connections.map((row) => row.state)).toEqual([
        ConnectionStates.ACTIVE,
      ]);
      expect(JSON.stringify(view)).not.toContain("4242");
    });

    it("answers a saved secret's last four, date, who and host", async () => {
      const saved = await seed({
        type: ConnectionTypes.ANTHROPIC,
        state: ConnectionStates.PENDING,
        host: "api.anthropic.com",
        setBy: brandReviewerId(BigInt(REVIEWER_ID)),
      });

      const view = await readView(await signInOperator());

      expect(view.connections).toEqual([
        {
          id: saved.id,
          type: ConnectionTypes.ANTHROPIC,
          host: "api.anthropic.com",
          state: ConnectionStates.PENDING,
          lastFour: "WXYZ",
          setBy: String(REVIEWER_ID),
          setAt: SET_AT.toISOString(),
        },
      ]);
    });

    it("answers the last check's date and the service's error", async () => {
      await seed({
        type: ConnectionTypes.OPENAI,
        state: ConnectionStates.FAILING,
        secret: OPENAI_SECRET,
        lastCheckAt: CHECKED_AT,
        lastCheckError: CHECK_ERROR,
      });

      const view = await readView(await signInOperator());

      expect(view.connections).toMatchObject([
        {
          state: ConnectionStates.FAILING,
          lastFour: "QRST",
          lastCheckAt: CHECKED_AT.toISOString(),
          lastCheckError: CHECK_ERROR,
        },
      ]);
    });

    it("answers a row in every state, by type and then by date", async () => {
      const later = new Date(SET_AT.getTime() + 60_000);
      await seed({
        type: ConnectionTypes.OPENAI,
        state: ConnectionStates.REJECTED,
        lastCheckAt: CHECKED_AT,
        lastCheckError: CHECK_ERROR,
      });
      await seed({
        type: ConnectionTypes.ANTHROPIC,
        state: ConnectionStates.PENDING,
        setAt: later,
      });
      await seed({
        type: ConnectionTypes.ANTHROPIC,
        state: ConnectionStates.ACTIVE,
      });
      await seed({
        type: ConnectionTypes.OPENROUTER,
        state: ConnectionStates.RETIRED,
        retiredAt: RETIRED_AT,
      });
      await seed({
        type: ConnectionTypes.OPENAI,
        state: ConnectionStates.FAILING,
        setAt: later,
      });

      const view = await readView(await signInOperator());

      expect(
        view.connections.map((row) => [row.type, row.state, row.retiredAt]),
      ).toEqual([
        [ConnectionTypes.ANTHROPIC, ConnectionStates.ACTIVE, undefined],
        [ConnectionTypes.ANTHROPIC, ConnectionStates.PENDING, undefined],
        [ConnectionTypes.OPENAI, ConnectionStates.REJECTED, undefined],
        [ConnectionTypes.OPENAI, ConnectionStates.FAILING, undefined],
        [
          ConnectionTypes.OPENROUTER,
          ConnectionStates.RETIRED,
          RETIRED_AT.toISOString(),
        ],
      ]);
    });

    it("never answers a secret, a sealed secret or a key name", async () => {
      await seed({
        type: ConnectionTypes.ANTHROPIC,
        state: ConnectionStates.ACTIVE,
      });
      const rows = await harness.raw("select sealed_secret from connection");
      const sealed = rows.map((row) => row["sealed_secret"]);

      const res = await read(buildApp(), await signInOperator());
      const body = await res.text();

      expect(res.status).toBe(200);
      expect(sealed).toEqual([expect.stringMatching(/^v1\./)]);
      expect(body).not.toContain(ANTHROPIC_SECRET);
      expect(body).not.toContain(String(sealed[0]));
      expect(body).not.toContain(KEY_REF);
      expect(body).not.toMatch(/sealed|keyRef|key_ref|secret/i);
    });

    it("tells the browser not to store the answer", async () => {
      const res = await read(buildApp(), await signInOperator());

      expect(res.headers.get("cache-control")).toBe("no-store");
    });
  });

  describe("who may read", () => {
    it("answers 401 without a session", async () => {
      const res = await buildApp().request(ROOT);

      expect(res.status).toBe(401);
    });

    it("refuses an Operator's API token with 403 human-only", async () => {
      const token = await seedApiToken(
        harness.handle,
        kp,
        AccessLevels.EXTERNAL_WRITE,
      );

      const res = await buildApp().request(ROOT, {
        headers: { Authorization: `Bearer ${token}` },
      });

      expect(res.status).toBe(403);
      expect(await readCode(res)).toBe(ApiErrorCodes.HUMAN_ONLY);
    });

    it("refuses a signed-in person who is no Operator", async () => {
      await seed({
        type: ConnectionTypes.ANTHROPIC,
        state: ConnectionStates.ACTIVE,
      });
      const { cookie } = await seedSignIn(harness.handle, kp, {
        reviewer: { id: brandReviewerId(CARA.id), login: CARA.login },
      });

      const res = await read(buildApp(), cookie);
      const body = await res.text();

      expect(res.status).toBe(403);
      expect(body).toContain(ApiErrorCodes.OPERATOR_ONLY);
      expect(body).not.toContain("WXYZ");
    });
  });
});
