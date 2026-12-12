// The Connection seal: a secret opens only in its own row, for its own type
// and host, under the key ref that sealed it, and no failure says anything of
// the secret, the key or the sealed text.
import { randomBytes } from "node:crypto";
import { ConnectionStates, ConnectionTypes } from "types/connections";
import type { Result } from "types/utils";
import { describe, expect, it } from "vitest";
import {
  CryptoErrorCodes,
  createEnvKeyProvider,
  decryptToken,
  encryptToken,
  type CryptoError,
  type KeyProvider,
} from "../src/auth/crypto";
import { GrantSealedColumns, type GrantSealBinding } from "../src/auth/types";
import {
  openConnectionSecret,
  sealConnectionSecret,
} from "../src/stores/connections/seal";
import type {
  ConnectionSealBinding,
  SealedConnection,
} from "../src/stores/connections/types";
import { isConnectionId, isGrantRowId } from "../src/types";
import { brandWith } from "./helpers";

const KEY_REF = "SETTINGS_KEY_V1";
const OTHER_KEY_REF = "SETTINGS_KEY_V2";
const SECRET = "sk-ant-api03-not-a-real-key-0123456789abcdef";
const KEY_B64 = randomBytes(32).toString("base64");
const PROVIDER: KeyProvider = createEnvKeyProvider({
  [KEY_REF]: KEY_B64,
  [OTHER_KEY_REF]: KEY_B64,
});
const BINDING: ConnectionSealBinding = {
  id: brandWith(isConnectionId, "0b0e7c1e-5d0f-4a52-9c63-0f6f1c8f2a11"),
  type: ConnectionTypes.ANTHROPIC,
  host: "api.anthropic.com",
};
const OTHER_ID = brandWith(
  isConnectionId,
  "7a3c9a54-1b1d-4a0e-8a5b-6f2f6f0d9c22",
);
const GRANT_BINDING: GrantSealBinding = {
  grantId: brandWith(isGrantRowId, 41n),
  column: GrantSealedColumns.ACCESS_TOKEN,
};

async function sealSecret(
  secret: string = SECRET,
  binding: ConnectionSealBinding = BINDING,
): Promise<string> {
  const sealed = await sealConnectionSecret(PROVIDER, KEY_REF, secret, binding);
  if (!sealed.ok) {
    throw new Error(`setup: seal failed (${sealed.error.code})`);
  }
  return sealed.value;
}

function makeSealedRow(
  sealedSecret: string,
  overrides: Partial<SealedConnection> = {},
): SealedConnection {
  return {
    ...BINDING,
    state: ConnectionStates.ACTIVE,
    keyRef: KEY_REF,
    sealedSecret,
    lastCheckAt: undefined,
    lastCheckError: undefined,
    ...overrides,
  };
}

function readFailure(result: Result<string, CryptoError>): CryptoError {
  if (result.ok) {
    throw new Error("expected the seal to refuse");
  }
  return result.error;
}

/** Everything a failure may never repeat. */
function expectSilent(error: CryptoError, sealedSecret: string): void {
  const said = JSON.stringify(error);
  expect(said).not.toContain(SECRET);
  expect(said).not.toContain(KEY_B64);
  expect(said).not.toContain(sealedSecret);
}

describe("the Connection seal", () => {
  it("opens back to the secret it sealed", async () => {
    const sealedSecret = await sealSecret();

    const opened = await openConnectionSecret(
      PROVIDER,
      makeSealedRow(sealedSecret),
    );

    expect(opened).toEqual({ ok: true, value: SECRET });
  });

  it("writes a v1 text of four segments that holds no plaintext", async () => {
    const sealedSecret = await sealSecret();

    expect(sealedSecret.startsWith("v1.")).toBe(true);
    expect(sealedSecret.split(".")).toHaveLength(4);
    expect(sealedSecret).not.toContain(SECRET);
  });

  it("seals one secret to a different text each time", async () => {
    const first = await sealSecret();
    const second = await sealSecret();

    expect(first).not.toBe(second);
  });

  it.each([
    ["row id", { id: OTHER_ID }],
    ["type", { type: ConnectionTypes.OPENAI }],
    ["host", { host: "api.anthropic.com.example" }],
    ["key ref", { keyRef: OTHER_KEY_REF }],
  ] as const)("does not open under another %s", async (_name, change) => {
    const sealedSecret = await sealSecret();

    const error = readFailure(
      await openConnectionSecret(PROVIDER, makeSealedRow(sealedSecret, change)),
    );

    expect(error.code).toBe(CryptoErrorCodes.AUTHENTICATION_FAILED);
    expectSilent(error, sealedSecret);
  });

  it("keeps a host that holds the separator apart from the key ref beside it", async () => {
    const splitRef = `b","${KEY_REF}`;
    const provider = createEnvKeyProvider({
      [KEY_REF]: KEY_B64,
      [splitRef]: KEY_B64,
    });
    const sealed = await sealConnectionSecret(provider, KEY_REF, SECRET, {
      ...BINDING,
      host: 'a","b',
    });
    if (!sealed.ok) {
      throw new Error(`setup: seal failed (${sealed.error.code})`);
    }

    const error = readFailure(
      await openConnectionSecret(
        provider,
        makeSealedRow(sealed.value, { host: "a", keyRef: splitRef }),
      ),
    );

    expect(error.code).toBe(CryptoErrorCodes.AUTHENTICATION_FAILED);
  });

  it("refuses an empty secret", async () => {
    const sealed = await sealConnectionSecret(PROVIDER, KEY_REF, "", BINDING);

    expect(readFailure(sealed).code).toBe(CryptoErrorCodes.EMPTY_PLAINTEXT);
  });

  it("answers key-unavailable for a key ref the provider lacks", async () => {
    const sealed = await sealConnectionSecret(
      PROVIDER,
      "SETTINGS_KEY_V9",
      SECRET,
      BINDING,
    );
    const sealedSecret = await sealSecret();
    const opened = await openConnectionSecret(
      PROVIDER,
      makeSealedRow(sealedSecret, { keyRef: "SETTINGS_KEY_V9" }),
    );

    expect(readFailure(sealed).code).toBe(CryptoErrorCodes.KEY_UNAVAILABLE);
    expect(readFailure(opened).code).toBe(CryptoErrorCodes.KEY_UNAVAILABLE);
    expectSilent(readFailure(opened), sealedSecret);
  });
});

describe("the Connection seal against a damaged or foreign text", () => {
  it("answers unknown-version for a grant's sealed token", async () => {
    const grantToken = await encryptToken(
      PROVIDER,
      KEY_REF,
      SECRET,
      GRANT_BINDING,
    );
    if (!grantToken.ok) {
      throw new Error("setup: grant seal failed");
    }

    const error = readFailure(
      await openConnectionSecret(PROVIDER, makeSealedRow(grantToken.value)),
    );

    expect(error.code).toBe(CryptoErrorCodes.UNKNOWN_VERSION);
    expectSilent(error, grantToken.value);
  });

  it("does not open as a grant's token", async () => {
    const sealedSecret = await sealSecret();

    const asVersionOne = await decryptToken(
      PROVIDER,
      KEY_REF,
      sealedSecret,
      GRANT_BINDING,
    );
    const asVersionTwo = await decryptToken(
      PROVIDER,
      KEY_REF,
      sealedSecret.replace("v1.", "v2."),
      GRANT_BINDING,
    );

    expect(readFailure(asVersionOne).code).toBe(
      CryptoErrorCodes.UNKNOWN_VERSION,
    );
    expect(readFailure(asVersionTwo).code).toBe(
      CryptoErrorCodes.AUTHENTICATION_FAILED,
    );
  });

  it("answers unknown-version for a prefix it never wrote", async () => {
    const sealedSecret = await sealSecret();

    const error = readFailure(
      await openConnectionSecret(
        PROVIDER,
        makeSealedRow(sealedSecret.replace("v1.", "v3.")),
      ),
    );

    expect(error.code).toBe(CryptoErrorCodes.UNKNOWN_VERSION);
  });

  it.each([
    ["a missing segment", (sealed: string) => sealed.split(".").slice(0, 3)],
    ["an extra segment", (sealed: string) => [...sealed.split("."), "AAAA"]],
    [
      "a segment that is not base64",
      (sealed: string) => ["v1", "!!!!", ...sealed.split(".").slice(2)],
    ],
    [
      "a truncated tag",
      (sealed: string) => [...sealed.split(".").slice(0, 3), "AAAA"],
    ],
  ] as const)("answers malformed-ciphertext for %s", async (_name, damage) => {
    const sealedSecret = await sealSecret();
    const damaged = damage(sealedSecret).join(".");

    const error = readFailure(
      await openConnectionSecret(PROVIDER, makeSealedRow(damaged)),
    );

    expect(error.code).toBe(CryptoErrorCodes.MALFORMED_CIPHERTEXT);
    expectSilent(error, sealedSecret);
  });

  it("answers authentication-failed for a changed ciphertext byte", async () => {
    const sealedSecret = await sealSecret();
    const [version, iv, ciphertext, tag] = sealedSecret.split(".");
    const bytes = Buffer.from(ciphertext ?? "", "base64");
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    const tampered = [version, iv, bytes.toString("base64"), tag].join(".");

    const error = readFailure(
      await openConnectionSecret(PROVIDER, makeSealedRow(tampered)),
    );

    expect(error.code).toBe(CryptoErrorCodes.AUTHENTICATION_FAILED);
    expectSilent(error, sealedSecret);
  });
});
