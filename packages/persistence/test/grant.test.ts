// Grant boundary tests: `createGrantAuth` against real migrations on PGlite.
// Covers the insert, every branch of the serialized `refreshGrant` CAS, and
// `retireGrant` (the other referent-delete paths live in the session and purge
// suites). A true concurrent race on one
// FOR UPDATE lock is NOT expressible on single-connection PGlite: the
// already-rotated case pins the loser's observable behavior, and the live
// interleaving is exercised against real Postgres.
import { randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  CryptoErrorCodes,
  createEnvKeyProvider,
  decryptToken,
} from "../src/auth/crypto";
import {
  createGrantAuth,
  GrantAuthErrorCodes,
  insertSealedGrant,
  type GithubGrantRow,
  type GrantCreateInput,
  type GrantRefreshPatch,
  type GrantRefreshRejection,
} from "../src/auth/grant";
import { GrantSealedColumns } from "../src/auth/types";
import { createSessionAuth } from "../src/auth/session";
import { createTokenAuth } from "../src/auth/token";
import { internal } from "../src/db/handle";
import { githubGrant } from "../src/schema/github-grant";
import { isReviewerId, type GrantRowId, type ReviewerId } from "../src/types";
import type { Result } from "types/utils";
import { AccessLevels } from "types/access-levels";
import { brandWith, registerSharedPglite } from "./helpers";

const shared = registerSharedPglite();

const REVIEWER: ReviewerId = brandWith(isReviewerId, 777n);
const FUTURE = new Date("2027-01-01T00:00:00Z");
const ROTATED_EXPIRY = new Date("2027-06-01T00:00:00Z");

const KEY_REF = "SESSION_KEY_V1";
const KEY_PROVIDER = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});
const ACCESS_TOKEN = "ghu_access";
const REFRESH_TOKEN = "ghr_refresh";

function createInput(): GrantCreateInput {
  return {
    userId: REVIEWER,
    accessToken: ACCESS_TOKEN,
    refreshToken: REFRESH_TOKEN,
    keyProvider: KEY_PROVIDER,
    keyRef: KEY_REF,
    refreshExpiresAt: FUTURE,
  };
}

async function makeGrant(): Promise<GithubGrantRow> {
  const created = await insertSealedGrant(
    internal(shared.handle),
    createInput(),
  );
  if (!created.ok) {
    throw new Error(`setup: the grant insert failed (${created.error.code})`);
  }
  return created.value;
}

function NEVER_CALLED(): Promise<
  Result<GrantRefreshPatch, GrantRefreshRejection>
> {
  throw new Error("refresh callback must not be called");
}

describe("insertSealedGrant / createGrantAuth.refreshGrant", () => {
  it("seals each token to the new row's own id and column", async () => {
    const grant = await makeGrant();

    const access = await decryptToken(
      KEY_PROVIDER,
      grant.keyRef,
      grant.ghTokenCiphertext,
      { grantId: grant.id, column: GrantSealedColumns.ACCESS_TOKEN },
    );
    const refresh = await decryptToken(
      KEY_PROVIDER,
      grant.keyRef,
      grant.ghRefreshTokenCiphertext,
      { grantId: grant.id, column: GrantSealedColumns.REFRESH_TOKEN },
    );
    expect(access).toEqual({ ok: true, value: ACCESS_TOKEN });
    expect(refresh).toEqual({ ok: true, value: REFRESH_TOKEN });
  });

  it("inserts nothing when the key cannot be resolved", async () => {
    const created = await insertSealedGrant(internal(shared.handle), {
      ...createInput(),
      keyProvider: createEnvKeyProvider({}),
    });

    expect(created.ok).toBe(false);
    if (created.ok) {
      throw new Error("unreachable");
    }
    expect(created.error.code).toBe(CryptoErrorCodes.KEY_UNAVAILABLE);
    const rows = await internal(shared.handle).select().from(githubGrant);
    expect(rows).toEqual([]);
  });

  it("stores the GitHub user the grant belongs to", async () => {
    const auth = createGrantAuth(shared.handle);
    const grant = await makeGrant();

    const read = await auth.getGrant(grant.id);
    expect(read?.userId).toBe(777n);
  });

  it("applies the patch and returns the updated row when stale", async () => {
    const auth = createGrantAuth(shared.handle);
    const grant = await makeGrant();
    const patch: GrantRefreshPatch = {
      ghTokenCiphertext: "v2.rotated-access",
      ghRefreshTokenCiphertext: "v2.rotated-refresh",
      keyRef: KEY_REF,
      refreshExpiresAt: ROTATED_EXPIRY,
    };
    const refresh = vi.fn().mockResolvedValue({ ok: true, value: patch });

    const result = await auth.refreshGrant(
      grant.id,
      grant.ghTokenCiphertext, // matches the stored ciphertext → refresh proceeds
      refresh,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("unreachable");
    }
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(result.value.ghTokenCiphertext).toBe("v2.rotated-access");
    expect(result.value.ghRefreshTokenCiphertext).toBe("v2.rotated-refresh");
    expect(result.value.refreshExpiresAt).toEqual(ROTATED_EXPIRY);

    // Persisted, not just returned.
    const rows = await internal(shared.handle)
      .select()
      .from(githubGrant)
      .where(eq(githubGrant.id, grant.id));
    expect(rows[0]?.ghTokenCiphertext).toBe("v2.rotated-access");
    expect(rows[0]?.refreshExpiresAt).toEqual(ROTATED_EXPIRY);
  });

  it("skips the callback when the pair was already rotated under the lock", async () => {
    const auth = createGrantAuth(shared.handle);
    const grant = await makeGrant();

    const result = await auth.refreshGrant(
      grant.id,
      "v2.stale-access-we-had", // ≠ the stored ciphertext → already rotated
      NEVER_CALLED,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("unreachable");
    }
    // Returned as-is, untouched: the stored (fresh) pair stands.
    expect(result.value.ghTokenCiphertext).toBe(grant.ghTokenCiphertext);
    expect(result.value.refreshExpiresAt).toEqual(FUTURE);
  });

  it("leaves the row untouched and returns REFRESH_REJECTED on rejection", async () => {
    const auth = createGrantAuth(shared.handle);
    const grant = await makeGrant();
    const refresh = vi.fn().mockResolvedValue({
      ok: false,
      error: { reason: "github-refresh-failed" },
    });

    const result = await auth.refreshGrant(
      grant.id,
      grant.ghTokenCiphertext,
      refresh,
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GrantAuthErrorCodes.REFRESH_REJECTED);

    const rows = await internal(shared.handle)
      .select()
      .from(githubGrant)
      .where(eq(githubGrant.id, grant.id));
    expect(rows[0]?.ghTokenCiphertext).toBe(grant.ghTokenCiphertext);
  });

  it("returns NOT_FOUND for an absent grant id", async () => {
    const auth = createGrantAuth(shared.handle);
    const grant = await makeGrant();
    await internal(shared.handle).delete(githubGrant);
    const result = await auth.refreshGrant(
      grant.id,
      grant.ghTokenCiphertext,
      NEVER_CALLED,
    );
    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("unreachable");
    }
    expect(result.error.code).toBe(GrantAuthErrorCodes.NOT_FOUND);
  });
});

const RETIRED_AT = new Date("2026-10-23T12:00:00Z");
const EARLIER_REVOKE = new Date("2026-10-01T00:00:00Z");

async function makeSession(grantId: GrantRowId, hashChar: string) {
  await createSessionAuth(shared.handle).createSession({
    sessionTokenHash: hashChar.repeat(64),
    reviewerId: REVIEWER,
    reviewerLogin: "octocat",
    grantId,
    expiresAt: FUTURE,
  });
  return hashChar.repeat(64);
}

async function makeToken(grantId: GrantRowId, name: string) {
  return createTokenAuth(shared.handle).mintToken({
    userId: REVIEWER,
    name,
    scope: AccessLevels.EXTERNAL_WRITE,
    tokenHash: name.padEnd(64, "0"),
    grantId,
    expiresAt: FUTURE,
  });
}

async function readTokenRevokedAt(name: string): Promise<Date | null> {
  const tokens = await createTokenAuth(shared.handle).listForUser(REVIEWER);
  const token = tokens.find((row) => row.name === name);
  if (token === undefined) {
    throw new Error(`token ${name} not found`);
  }
  return token.revokedAt;
}

describe("createGrantAuth.retireGrant", () => {
  it("deletes the grant's sessions and leaves another grant's session", async () => {
    const auth = createGrantAuth(shared.handle);
    const dead = await makeGrant();
    const live = await makeGrant();
    const deadHash = await makeSession(dead.id, "b");
    const liveHash = await makeSession(live.id, "c");

    await auth.retireGrant(dead.id, RETIRED_AT);

    const sessions = createSessionAuth(shared.handle);
    expect(await sessions.findSession(deadHash)).toBeUndefined();
    expect((await sessions.findSession(liveHash))?.grant.id).toBe(live.id);
  });

  it("revokes only the grant's live tokens and keeps an earlier revoke", async () => {
    const auth = createGrantAuth(shared.handle);
    const dead = await makeGrant();
    const live = await makeGrant();
    await makeToken(dead.id, "dead-live");
    const alreadyRevoked = await makeToken(dead.id, "dead-revoked");
    await createTokenAuth(shared.handle).revokeToken(
      REVIEWER,
      alreadyRevoked.id,
      EARLIER_REVOKE,
    );
    await makeToken(live.id, "other-grant");

    await auth.retireGrant(dead.id, RETIRED_AT);

    expect(await readTokenRevokedAt("dead-live")).toEqual(RETIRED_AT);
    expect(await readTokenRevokedAt("dead-revoked")).toEqual(EARLIER_REVOKE);
    expect(await readTokenRevokedAt("other-grant")).toBeNull();
  });

  it("deletes a grant that only sessions referenced", async () => {
    const auth = createGrantAuth(shared.handle);
    const grant = await makeGrant();
    await makeSession(grant.id, "d");

    await auth.retireGrant(grant.id, RETIRED_AT);

    expect(await auth.getGrant(grant.id)).toBeUndefined();
  });

  it("keeps a grant its revoked tokens still reference", async () => {
    const auth = createGrantAuth(shared.handle);
    const grant = await makeGrant();
    await makeSession(grant.id, "e");
    await makeToken(grant.id, "kept-row");

    await auth.retireGrant(grant.id, RETIRED_AT);

    expect((await auth.getGrant(grant.id))?.id).toBe(grant.id);
  });
});
