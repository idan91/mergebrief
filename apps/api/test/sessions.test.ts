import { randomBytes } from "node:crypto";
import { createTokenAuth, type KeyProvider } from "persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, type ApiApp } from "../src/index";
import {
  REVIEWER_ID,
  SAME_ORIGIN_HEADERS,
  SECRET,
  brandReviewerId,
  buildAuthDeps,
  createKeyProvider,
  getRequestUrl,
  hashSha256Hex,
  makeExpiryYearFromNow,
} from "./fixtures";
import { testLogger } from "./logging";
import { UNUSED_INSTALLATION_DEPS } from "./reviewer-github";
import { AccessLevels } from "types/access-levels";
import { registerSharedPglite, countRows } from "./shared-pglite";
import { seedApiToken, seedSignIn } from "./sign-in";

const OTHER_REVIEWER_ID = 777;
const REVOKE_PATH = "/api/auth/sessions";

describe("DELETE /api/auth/sessions", () => {
  const harness = registerSharedPglite();
  let kp: KeyProvider;
  let app: ApiApp;
  let fetchFn: ReturnType<typeof vi.fn>;
  const reviewer = brandReviewerId(BigInt(REVIEWER_ID));
  const otherReviewer = brandReviewerId(BigInt(OTHER_REVIEWER_ID));

  beforeEach(() => {
    fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchFn);
    kp = createKeyProvider();
    app = createApp({
      logger: testLogger(),
      handle: harness.handle,
      webhookSecret: SECRET,
      auth: buildAuthDeps(kp),
      ...UNUSED_INSTALLATION_DEPS,
    });
  });

  function revokeAll(cookie: string, headers: Record<string, string> = {}) {
    return app.request(REVOKE_PATH, {
      method: "DELETE",
      headers: {
        ...SAME_ORIGIN_HEADERS,
        Cookie: `__Host-mergebrief_session=${cookie}`,
        ...headers,
      },
    });
  }

  function probe(cookie: string) {
    return app.request("/api/auth/session", {
      headers: { Cookie: `__Host-mergebrief_session=${cookie}` },
    });
  }

  it("revokes every session of the reviewer and clears the cookie", async () => {
    const laptop = await seedSignIn(harness.handle, kp);
    const phone = await seedSignIn(harness.handle, kp);
    const stranger = await seedSignIn(harness.handle, kp, {
      reviewer: { id: otherReviewer, login: "stranger" },
    });

    const res = await revokeAll(laptop.cookie);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ revoked: 2 });
    expect(res.headers.get("cache-control")).toBe("no-store");
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie.startsWith("__Host-mergebrief_session=")).toBe(true);
    expect(setCookie).toContain("Secure");
    expect(setCookie).toMatch(/Max-Age=0/i);

    expect((await probe(laptop.cookie)).status).toBe(401);
    expect((await probe(phone.cookie)).status).toBe(401);
    expect((await probe(stranger.cookie)).status).toBe(200);
    expect(await countRows(harness, "auth_session")).toBe(1);
  });

  it("revokes each orphaned grant's token at GitHub", async () => {
    const laptop = await seedSignIn(harness.handle, kp);
    await seedSignIn(harness.handle, kp);

    await revokeAll(laptop.cookie);

    const deleteUrls = fetchFn.mock.calls
      .map((call) => getRequestUrl(call[0] as string | URL | Request))
      .filter((url) => url.includes("/applications/"));
    expect(deleteUrls).toEqual([
      "https://api.github.com/applications/Iv1.test-client-id/token",
      "https://api.github.com/applications/Iv1.test-client-id/token",
    ]);
  });

  it("keeps a grant an API token still links", async () => {
    const seeded = await seedSignIn(harness.handle, kp);
    const plaintext = `mergebrief_${randomBytes(32).toString("base64url")}`;
    await createTokenAuth(harness.handle).mintToken({
      scope: AccessLevels.READ,
      userId: reviewer,
      userLogin: "octocat",
      name: "ci-token",
      tokenHash: hashSha256Hex(plaintext),
      grantId: seeded.grantId,
      expiresAt: makeExpiryYearFromNow(),
    });

    const res = await revokeAll(seeded.cookie);

    expect(res.status).toBe(200);
    expect(await countRows(harness, "auth_session")).toBe(0);
    expect(await countRows(harness, "github_grant")).toBe(1);
    const viaBearer = await app.request("/api/capabilities", {
      headers: { Authorization: `Bearer ${plaintext}` },
    });
    expect(viaBearer.status).toBe(200);
  });

  it("answers 401 without a cookie and ignores Bearer", async () => {
    await seedSignIn(harness.handle, kp);
    const plaintext = await seedApiToken(
      harness.handle,
      kp,
      AccessLevels.EXTERNAL_WRITE,
    );

    const bare = await app.request(REVOKE_PATH, {
      method: "DELETE",
      headers: SAME_ORIGIN_HEADERS,
    });
    const viaBearer = await app.request(REVOKE_PATH, {
      method: "DELETE",
      headers: {
        ...SAME_ORIGIN_HEADERS,
        Authorization: `Bearer ${plaintext}`,
      },
    });

    expect(bare.status).toBe(401);
    expect(viaBearer.status).toBe(401);
    expect(await countRows(harness, "auth_session")).toBe(1);
  });

  it("writes one audit row naming the reviewer", async () => {
    const seeded = await seedSignIn(harness.handle, kp);

    await revokeAll(seeded.cookie);

    const rows = await harness.raw(
      "select operation, outcome, target_type, target_id::text as target_id from audit_log",
    );
    expect(rows).toEqual([
      {
        operation: "revoke-sessions",
        outcome: "ok",
        target_type: "reviewer",
        target_id: String(REVIEWER_ID),
      },
    ]);
  });
});
