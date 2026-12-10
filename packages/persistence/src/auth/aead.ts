// AES-256-GCM over text, the one cipher every seal in this package uses. A
// sealed text is `<version>.<iv_b64>.<ct_b64>.<tag_b64>` with a fresh 12-byte
// IV and the 16-byte tag. The caller owns the version, the key and the AAD,
// which is never stored. No failure message carries plaintext, key or
// ciphertext.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Result, ValueOf } from "types/utils";

const ALGORITHM = "aes-256-gcm";
/** AES-256 key size, in bytes. */
export const AEAD_KEY_BYTES = 32;
/** GCM standard nonce size, in bytes: one random IV per seal. */
const IV_BYTES = 12;
/** GCM authentication tag size, in bytes. */
const TAG_BYTES = 16;
/** Field delimiter. Safe: base64 never contains ".". */
const SEPARATOR = ".";
const SEGMENT_COUNT = 4;

export const SealedTextFailureCodes = {
  /** The sealed text is structurally invalid (segments, base64 or lengths). */
  MALFORMED_CIPHERTEXT: "malformed-ciphertext",
  /** The version prefix is not the one the caller opens. */
  UNKNOWN_VERSION: "unknown-version",
  /** GCM tag verification failed: tampering, a wrong key or a wrong AAD. */
  AUTHENTICATION_FAILED: "authentication-failed",
} as const;
export type SealedTextFailureCode = ValueOf<typeof SealedTextFailureCodes>;

export interface SealedTextFailure {
  readonly code: SealedTextFailureCode;
  /** Opaque, safe to log. */
  readonly message: string;
}

export interface SealTextInput {
  readonly version: string;
  readonly key: Buffer;
  readonly aad: Buffer;
  readonly plaintext: string;
}

/** The decoded fields of a sealed text, ready to open under a key. */
export interface SealedParts {
  readonly iv: Buffer;
  readonly ciphertext: Buffer;
  readonly tag: Buffer;
}

function failSealedText(
  code: SealedTextFailureCode,
  message: string,
): Result<never, SealedTextFailure> {
  return { ok: false, error: { code, message } };
}

const BASE64_SHAPE = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64_QUANTUM = 4;

/**
 * Strict canonical base64 decode. `Buffer.from(s, "base64")` drops invalid
 * characters silently, so the shape is checked and the value must re-encode
 * to itself.
 */
export function decodeBase64Strict(value: string): Buffer | undefined {
  if (
    value.length === 0 ||
    value.length % BASE64_QUANTUM !== 0 ||
    !BASE64_SHAPE.test(value)
  ) {
    return undefined;
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.toString("base64") !== value) {
    return undefined;
  }
  return decoded;
}

/** Seal `plaintext` under `key`, bound to `aad`. Two seals of one text differ. */
export function sealText(input: SealTextInput): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, input.key, iv);
  cipher.setAAD(input.aad);
  const ciphertext = Buffer.concat([
    cipher.update(input.plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    input.version,
    iv.toString("base64"),
    ciphertext.toString("base64"),
    tag.toString("base64"),
  ].join(SEPARATOR);
}

/** Split a sealed text into its fields. Needs no key, so a caller parses before it resolves one. */
export function parseSealedText(
  version: string,
  sealed: string,
): Result<SealedParts, SealedTextFailure> {
  const segments = sealed.split(SEPARATOR);
  if (segments.length !== SEGMENT_COUNT) {
    return failSealedText(
      SealedTextFailureCodes.MALFORMED_CIPHERTEXT,
      "ciphertext has an unexpected structure",
    );
  }
  const [sealedVersion, ivPart, ciphertextPart, tagPart] = segments;
  if (sealedVersion !== version) {
    return failSealedText(
      SealedTextFailureCodes.UNKNOWN_VERSION,
      "ciphertext version is not supported",
    );
  }

  const iv = decodeBase64Strict(ivPart ?? "");
  const ciphertext = decodeBase64Strict(ciphertextPart ?? "");
  const tag = decodeBase64Strict(tagPart ?? "");
  if (
    iv === undefined ||
    ciphertext === undefined ||
    tag === undefined ||
    iv.length !== IV_BYTES ||
    tag.length !== TAG_BYTES ||
    ciphertext.length === 0
  ) {
    return failSealedText(
      SealedTextFailureCodes.MALFORMED_CIPHERTEXT,
      "ciphertext segments are invalid",
    );
  }
  return { ok: true, value: { iv, ciphertext, tag } };
}

/** Open parsed fields under `key` and `aad`. A failed tag is one uniform failure. */
export function openSealedParts(
  key: Buffer,
  aad: Buffer,
  parts: SealedParts,
): Result<string, SealedTextFailure> {
  try {
    const decipher = createDecipheriv(ALGORITHM, key, parts.iv);
    decipher.setAAD(aad);
    decipher.setAuthTag(parts.tag);
    const plaintext = Buffer.concat([
      decipher.update(parts.ciphertext),
      decipher.final(),
    ]);
    return { ok: true, value: plaintext.toString("utf8") };
  } catch {
    // `final()` throws on a tag mismatch. Its error carries nothing useful and
    // must not leak key or plaintext state.
    return failSealedText(
      SealedTextFailureCodes.AUTHENTICATION_FAILED,
      "ciphertext authentication failed",
    );
  }
}
