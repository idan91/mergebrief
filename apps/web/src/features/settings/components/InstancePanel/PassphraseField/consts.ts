import { SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH } from "contract";
import type { TranslationKey } from "i18n";

/** Header characters one UTF-16 unit can cost: up to 3 UTF-8 bytes, which base64 spends 4 characters on. */
const HEADER_CHARACTERS_PER_UNIT = 4;

/**
 * The longest passphrase the field takes, in UTF-16 units, as `maxLength`
 * counts them. Any text this long still fits the header bound, so the
 * server never meets a passphrase too long to read.
 */
export const PASSPHRASE_MAX_LENGTH =
  SETTINGS_PASSPHRASE_HEADER_MAX_LENGTH / HEADER_CHARACTERS_PER_UNIT;

export const EMPTY_PASSPHRASE: TranslationKey = "instance.passphrase.empty";
