/**
 * How many wrong host passphrases lock the saves that need one, and for how
 * long. Wrong tries count inside a window as long as the lock, starting at
 * the first wrong try.
 */
export const SettingsPassphraseLimits = {
  MAX_WRONG_TRIES: 5,
  LOCK_MINUTES: 15,
} as const;
