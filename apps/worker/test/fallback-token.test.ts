// The URL fallback token as a url-box job reads it: opened per job for the
// account that owns it, and named by its key ref when it does not open.
import { randomBytes } from "node:crypto";
import { OperatorTokenReads } from "github";
import { createConnectionStore, createEnvKeyProvider } from "persistence";
import { seedConnection } from "persistence/testing";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import { describe, expect, it, vi } from "vitest";
import { createFallbackTokenSource } from "../src/connections/fallback-token";
import { captureLogger, makeReviewerId } from "./generate/helpers";
import { registerSharedPglite } from "./shared-pglite";

const shared = registerSharedPglite();

const KEY_REF = "SETTINGS_KEY_V1";
const KEYS = createEnvKeyProvider({
  [KEY_REF]: randomBytes(32).toString("base64"),
});
const TOKEN = "github_pat_worker_fallback_0123456789";
const OWNER = makeReviewerId(5151n);

async function seedToken(ownerId = OWNER): Promise<void> {
  await seedConnection(shared.handle, {
    type: ConnectionTypes.GITHUB,
    state: ConnectionStates.ACTIVE,
    secret: TOKEN,
    host: "https://api.github.com",
    keyProvider: KEYS,
    keyRef: KEY_REF,
    ownerId,
  });
}

async function seedOwnerlessToken(): Promise<void> {
  await seedConnection(shared.handle, {
    type: ConnectionTypes.GITHUB,
    state: ConnectionStates.ACTIVE,
    secret: TOKEN,
    host: "https://api.github.com",
    keyProvider: KEYS,
    keyRef: KEY_REF,
  });
}

function openSource(keyProvider = KEYS) {
  const log = captureLogger();
  const requestCheck = vi.fn();
  const source = createFallbackTokenSource({
    store: createConnectionStore(shared.handle),
    keyProvider,
    log: log.logger,
    requestCheck,
  });
  return { source, log, requestCheck };
}

describe("the worker's URL fallback token", () => {
  it("opens the token for the job of the account that owns it", async () => {
    await seedToken();

    expect(await openSource().source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.OWNED,
      token: TOKEN,
    });
  });

  it("serves another account's job nothing", async () => {
    await seedToken();

    expect(await openSource().source.openFor(makeReviewerId(6262n))).toEqual({
      kind: OperatorTokenReads.NOT_SERVED,
    });
  });

  it("names the key ref of a token that does not open, never the token", async () => {
    await seedToken();
    const { source, log } = openSource(createEnvKeyProvider({}));

    expect(await source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.NOT_SERVED,
    });
    expect(log.readLines()).toEqual([
      expect.objectContaining({ keyRef: KEY_REF, connectionType: "github" }),
    ]);
    expect(JSON.stringify(log.readLines())).not.toContain(TOKEN);
  });
});

describe("asking for the worker's token's check again", () => {
  it("asks while no check has read the token's owner", async () => {
    await seedOwnerlessToken();
    const { source, requestCheck } = openSource();

    expect(await source.openFor(OWNER)).toEqual({
      kind: OperatorTokenReads.OWNER_PENDING,
    });
    expect(requestCheck).toHaveBeenCalledTimes(1);
  });

  it("asks when a job's read finds the token refused", async () => {
    await seedToken();
    const { source, requestCheck } = openSource();

    source.reportRefused();

    expect(requestCheck).toHaveBeenCalledTimes(1);
  });
});
