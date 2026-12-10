// GitHub token encryption for the `github_grant` credential pair: AES-256-GCM
// (`aead.ts`) with a provider-resolved key, NOT a per-row envelope DEK. Every
// row stores the `key_ref` that sealed it, so a new key is a config change
// only. The AAD binds each ciphertext to its grant row, its column and its key
// ref: a copy into another row or column, or a read under another ref, fails
// the tag. Every expected failure is a `Result`, never a throw, and NO error
// message ever contains plaintext or key material.
import type { MaybePromise, Result, ValueOf } from "types/utils";
import {
  AEAD_KEY_BYTES,
  SealedTextFailureCodes,
  decodeBase64Strict,
  openSealedParts,
  parseSealedText,
  sealText,
} from "./aead";
import type { GrantSealBinding } from "./types";

/** The only format version this module emits or opens. */
const VERSION = "v2";
/** The table every sealed token lives in, as the AAD names it. */
const SEALED_TABLE = "github_grant";
const AAD_SEPARATOR = "|";

// ---------------------------------------------------------------------------
// Key provider interface + its env implementation.
// ---------------------------------------------------------------------------

/** Why a key could not be resolved. No value/material is ever surfaced. */
export const KeyErrorCodes = {
  /** The named env var is absent or empty. */
  MISSING: "missing",
  /** The env var value is not valid (canonical) base64. */
  MALFORMED: "malformed",
  /** The decoded key is not exactly 32 bytes (AES-256). */
  WRONG_LENGTH: "wrong-length",
} as const;
export type KeyErrorCode = ValueOf<typeof KeyErrorCodes>;

export interface KeyError {
  readonly code: KeyErrorCode;
  /** Safe to log: names the `keyRef`, never the key value. */
  readonly message: string;
}

/**
 * The key-resolution interface. `resolveKey` maps a `keyRef` to raw 32 key
 * bytes, or a `KeyError`. Returns a `MaybePromise` so a future async provider
 * (KMS) is a drop-in with no call-site change.
 */
export interface KeyProvider {
  resolveKey(keyRef: string): MaybePromise<Result<Buffer, KeyError>>;
}

/** What a key ref must look like to the env key provider: an environment variable's name. Every process that reads a key ref from its config checks it against this. */
export const KEY_REF_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/** Environment source: the composition root passes it in. */
type EnvSource = Record<string, string | undefined>;

/**
 * Env key provider: `keyRef` is an env var name (e.g. `"SESSION_KEY_V1"`) whose
 * value is base64-encoded 32 bytes. Missing / non-base64 / wrong-length all
 * yield a `KeyError` (never a throw).
 */
export function createEnvKeyProvider(env: EnvSource): KeyProvider {
  return {
    resolveKey(keyRef: string): Result<Buffer, KeyError> {
      const raw = env[keyRef];
      if (raw === undefined || raw.length === 0) {
        return {
          ok: false,
          error: {
            code: KeyErrorCodes.MISSING,
            message: `key env var "${keyRef}" is not set`,
          },
        };
      }
      const decoded = decodeBase64Strict(raw);
      if (decoded === undefined) {
        return {
          ok: false,
          error: {
            code: KeyErrorCodes.MALFORMED,
            message: `key env var "${keyRef}" is not valid base64`,
          },
        };
      }
      if (decoded.length !== AEAD_KEY_BYTES) {
        return {
          ok: false,
          error: {
            code: KeyErrorCodes.WRONG_LENGTH,
            message: `key env var "${keyRef}" must decode to ${AEAD_KEY_BYTES} bytes, got ${decoded.length}`,
          },
        };
      }
      return { ok: true, value: decoded };
    },
  };
}

// ---------------------------------------------------------------------------
// Crypto errors, expected failures. Messages never carry plaintext/key bytes.
// ---------------------------------------------------------------------------

export const CryptoErrorCodes = {
  /** The key provider could not resolve `keyRef` (see `cause`). */
  KEY_UNAVAILABLE: "key-unavailable",
  /** A seal was asked to hold nothing. Only the Connection seal refuses it. */
  EMPTY_PLAINTEXT: "empty-plaintext",
  ...SealedTextFailureCodes,
} as const;
export type CryptoErrorCode = ValueOf<typeof CryptoErrorCodes>;

export interface CryptoError {
  readonly code: CryptoErrorCode;
  /** Opaque, safe-to-log. Never contains plaintext or key material. */
  readonly message: string;
  /** Present only for `keyUnavailable`: the underlying key-resolution error. */
  readonly cause?: KeyError;
}

function cryptoFail(
  code: CryptoErrorCode,
  message: string,
  cause?: KeyError,
): Result<never, CryptoError> {
  return {
    ok: false,
    error: cause === undefined ? { code, message } : { code, message, cause },
  };
}

/** The key `keyRef` names, or `key-unavailable` carrying why. */
export async function resolveSealKey(
  provider: KeyProvider,
  keyRef: string,
): Promise<Result<Buffer, CryptoError>> {
  const resolved = await provider.resolveKey(keyRef);
  if (!resolved.ok) {
    return cryptoFail(
      CryptoErrorCodes.KEY_UNAVAILABLE,
      `could not resolve key "${keyRef}"`,
      resolved.error,
    );
  }
  return resolved;
}

// Ciphertext format: v2.<iv_b64>.<ct_b64>.<tag_b64>, with a 12-byte random IV
// and the 16-byte GCM tag. The AAD is never stored: both sides rebuild it as
// v2|github_grant|<column>|<grant_id>|<key_ref>. An unknown prefix is a clean
// `UNKNOWN_VERSION` error rather than a misparse.

function buildAad(keyRef: string, binding: GrantSealBinding): Buffer {
  const fields = [
    VERSION,
    SEALED_TABLE,
    binding.column,
    String(binding.grantId),
    keyRef,
  ];
  return Buffer.from(fields.join(AAD_SEPARATOR), "utf8");
}

/**
 * Encrypt `plaintext` (a GitHub token) under the key named by `keyRef`, bound
 * to the grant row and column it will be stored in. A fresh random IV per call
 * means two encryptions of the same plaintext differ. Returns the `v2.…` string.
 */
export async function encryptToken(
  provider: KeyProvider,
  keyRef: string,
  plaintext: string,
  binding: GrantSealBinding,
): Promise<Result<string, CryptoError>> {
  const key = await resolveSealKey(provider, keyRef);
  if (!key.ok) {
    return key;
  }
  const sealed = sealText({
    version: VERSION,
    key: key.value,
    aad: buildAad(keyRef, binding),
    plaintext,
  });
  return { ok: true, value: sealed };
}

/**
 * Decrypt a `v2.…` string produced by `encryptToken`, using the key named by
 * the row's `keyRef` and the binding it was sealed under. Auth-tag failure
 * (tampering, wrong key, wrong row, column or key ref), malformed input and an
 * unknown version all return a `Result` error carrying NO plaintext or key.
 */
export async function decryptToken(
  provider: KeyProvider,
  keyRef: string,
  ciphertext: string,
  binding: GrantSealBinding,
): Promise<Result<string, CryptoError>> {
  const parts = parseSealedText(VERSION, ciphertext);
  if (!parts.ok) {
    return parts;
  }
  const key = await resolveSealKey(provider, keyRef);
  if (!key.ok) {
    return key;
  }
  return openSealedParts(key.value, buildAad(keyRef, binding), parts.value);
}
