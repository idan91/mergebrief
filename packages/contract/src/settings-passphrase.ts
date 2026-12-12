// The host passphrase a loosening Instance settings save carries. It rides a
// request header, never the address or a body, as base64url (no padding) of
// its UTF-8, so any character the Operator types survives the header.

/** Lower-case, as Node and the log redaction both spell it. */
export const SETTINGS_PASSPHRASE_HEADER = "mergebrief-settings-passphrase";

/** The longest header value the API reads; a longer one carries no passphrase. */
export const SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH = 1024;

/** Header characters one UTF-16 unit can cost: up to 3 UTF-8 bytes, which base64 spends 4 characters on. */
const HEADER_CHARACTERS_PER_UNIT = 4;

/**
 * The longest passphrase a save can carry, in UTF-16 units, as `length` and
 * an input's `maxLength` count them. Any text this long fits the header
 * bound. Boot refuses a longer one, which no save could ever offer.
 */
export const SETTINGS_PASSPHRASE_MAX_LENGTH =
  SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH / HEADER_CHARACTERS_PER_UNIT;

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const BASE64_QUANTUM = 4;
/** A base64 length that leaves one character over is no whole byte. */
const DANGLING_REMAINDER = 1;

function encodeBinaryString(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return binary;
}

/** The header value for `passphrase`. Browser and Node alike. */
export function encodeSettingsPassphrase(passphrase: string): string {
  const binary = encodeBinaryString(new TextEncoder().encode(passphrase));
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/**
 * The passphrase a header carries, or `undefined` when it carries none: absent,
 * empty, longer than the bound, not base64url, or not UTF-8.
 */
export function decodeSettingsPassphrase(
  header: string | undefined,
): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  const fitsBound = header.length <= SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH;
  const isWellFormed =
    BASE64URL_PATTERN.test(header) &&
    header.length % BASE64_QUANTUM !== DANGLING_REMAINDER;
  if (!fitsBound || !isWellFormed) {
    return undefined;
  }

  try {
    const bytes = decodeBase64Url(header);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // A fatal decoder throws on bytes that are no UTF-8: no passphrase.
    return undefined;
  }
}
