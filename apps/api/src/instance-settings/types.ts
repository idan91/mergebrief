import type {
  InstanceSettingsStore,
  ReviewerId,
  SavedSetting,
  SavedSettings,
  SettingChange,
  SettingSaveFailure,
} from "persistence";
import type { SaveEffect } from "types/instance-settings";
import type { Result, ValueOf } from "types/utils";
import type { AuditValueChange } from "../product-operations/audit";
import type { AuthChannel } from "../routes/auth/session/types";
import type { SettingsPassphrase } from "./settings-passphrase";

/** Who is saving, as the request's credential shows them. */
export interface SettingSaver {
  readonly reviewerId: ReviewerId;
  readonly channel: AuthChannel;
  readonly isOperator: boolean;
  /**
   * When the browser session signed in with GitHub. Read only on the cookie
   * channel: an API token's principal carries the day the token was minted.
   */
  readonly signedInAt: Date;
}

/** One change an Operator made on the Instance tab, with the revision the page read. */
export interface OperatorSettingSave {
  readonly change: SettingChange;
  readonly readRevision: bigint;
  readonly effect: SaveEffect;
  /**
   * What the entry a removal names stands for, such as a GitHub id, where
   * the route read it. The audit row records it; an add carries its own.
   */
  readonly removedEntryKey?: string;
  /**
   * A single-value save's value in effect before it and the value it sets,
   * as the audit row records them. The route reads the old one.
   */
  readonly valueChange?: AuditValueChange;
}

/** A form an Operator saved as one: several changes, all stored at one revision or none. */
export interface OperatorSettingsSave {
  readonly changes: readonly SettingChange[];
  readonly readRevision: bigint;
  readonly effect: SaveEffect;
  /** What the audit row names as the setting saved: the form's name, never a value. */
  readonly setting: string;
  /** The form's one recorded value before and after, as the audit row records them. */
  readonly valueChange?: AuditValueChange;
  /** The list entry the form replaces, which the audit row names in place of the setting. */
  readonly replacedEntry?: ReplacedEntry;
}

export interface ReplacedEntry {
  readonly entryId: bigint;
  readonly entryKey: string;
}

export interface SaveSettingDeps {
  readonly store: InstanceSettingsStore;
  readonly now: () => Date;
  /** `SETTINGS_PASSPHRASE`; absent, no save asks for one. */
  readonly passphrase?: SettingsPassphrase | undefined;
}

/** What a route that saves Instance settings reads and writes through. */
export interface SettingSaveContext {
  readonly store: InstanceSettingsStore;
  readonly saveDeps: SaveSettingDeps;
}

/** Why the rules refused a save before the store saw it. */
export const SaveRuleFailures = {
  API_TOKEN: "api-token",
  NOT_OPERATOR: "not-operator",
  SIGN_IN_TOO_OLD: "sign-in-too-old",
  /** The save needs the passphrase and the request carried none it could read. Not a try. */
  PASSPHRASE_REQUIRED: "passphrase-required",
  PASSPHRASE_WRONG: "passphrase-wrong",
  /** Too many wrong tries; the request's passphrase was not read. */
  PASSPHRASE_LOCKED: "passphrase-locked",
} as const;
export type SaveRuleFailure = ValueOf<typeof SaveRuleFailures>;

/** Why a passphrase try refused, with when the lock ends where it is the lock. */
export type PassphraseRefusal =
  | {
      readonly failure:
        | typeof SaveRuleFailures.PASSPHRASE_REQUIRED
        | typeof SaveRuleFailures.PASSPHRASE_WRONG;
    }
  | {
      readonly failure: typeof SaveRuleFailures.PASSPHRASE_LOCKED;
      readonly lockedUntil: Date;
    };

export type PassphraseTryResult = Result<undefined, PassphraseRefusal>;

/**
 * The last rule of a loosening save on an instance with a passphrase. The
 * request layer supplies it, so it can read the header only once the earlier
 * rules passed and try it at most once per request.
 */
export type PassphraseRule = (
  passphrase: SettingsPassphrase,
) => Promise<SaveRuleFailure | undefined>;

export type SaveSettingFailure = SaveRuleFailure | SettingSaveFailure;

export type SaveSettingResult = Result<SavedSetting, SaveSettingFailure>;

export type SaveSettingsResult = Result<SavedSettings, SaveSettingFailure>;
