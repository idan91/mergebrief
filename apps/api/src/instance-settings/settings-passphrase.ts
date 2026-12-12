// The host passphrase `SETTINGS_PASSPHRASE` sets. Boot keeps only its SHA-256
// digest, inside a closure, so the value is never a field anything can log or
// serialize. Both sides are hashed before the compare, which makes the two
// buffers equal in length and the compare constant in time.
import { createHash, timingSafeEqual } from "node:crypto";

export interface SettingsPassphrase {
  /** Whether `offered` is the host passphrase, exactly as set. */
  matches(offered: string): boolean;
}

function digest(text: string): Buffer {
  return createHash("sha256").update(text, "utf8").digest();
}

export function createSettingsPassphrase(
  passphrase: string,
): SettingsPassphrase {
  const configured = digest(passphrase);
  return {
    matches: (offered) => timingSafeEqual(configured, digest(offered)),
  };
}

/** Unset, empty or only whitespace is no passphrase: saves need none. */
export function readSettingsPassphrase(
  value: string | undefined,
): SettingsPassphrase | undefined {
  if (value === undefined || value.trim() === "") {
    return undefined;
  }
  return createSettingsPassphrase(value);
}
