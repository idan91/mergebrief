import type { TranslationKey } from "i18n";
import type { TFunction } from "i18next";
import type { RefObject } from "react";
import type { InstanceConfigKey } from "types";

import type { ListNotice } from "../allowed-lists/types";
import type { NumberKeypad } from "../NumberField/types";
import type { StaleValues } from "../SaveOutcome";
import type { ValueCodec, ValueSaveCopy } from "../value-save/types";

/**
 * One generator knob or CLI timer that saves alone. `Value` is the set
 * value; `undefined` is not set, which the wire says as `null`, so the
 * generation's own default applies.
 */
export interface KnobSpec<Draft, Value> {
  readonly configKey: InstanceConfigKey;
  readonly labelKey: TranslationKey;
  readonly hintKey: TranslationKey;
  readonly codec: ValueCodec<Draft, Value | undefined>;
  readonly copy: ValueSaveCopy;
  /** Sends the save and answers the revision now stored. */
  readonly send: (
    value: Value | undefined,
    readRevision: string,
  ) => Promise<{ readonly revision: string }>;
  /** A set value in words, for the dialog and a stale refusal's two values. */
  readonly describe: (t: TFunction, value: Value) => string;
  /** The control saves on change, so a refused save puts it back. */
  readonly savesOnChange: boolean;
}

/** A knob typed into a short number field. */
export interface NumberKnobSpec extends KnobSpec<string, number> {
  readonly unitKey: TranslationKey;
  readonly keypad: NumberKeypad;
  /** What the field takes, said when the typed text breaks the rule. */
  readonly rule: ListNotice;
}

/** One knob's row as its controls draw it. */
export interface KnobRow<Draft, Control extends HTMLElement> {
  readonly draft: Draft;
  /** The stored value is not set, so the generation's default applies. */
  readonly atDefault: boolean;
  readonly dirty: boolean;
  readonly invalid: boolean;
  readonly saved: boolean;
  readonly sending: boolean;
  readonly problem: ListNotice | undefined;
  /** The problem line sits under a control that went back to the stored value, so Dismiss clears it. */
  readonly dismissable: boolean;
  readonly stale: StaleValues | undefined;
  /** An edit, a save on the wire, or a refusal that still holds a value: the row needs the Operator. */
  readonly held: boolean;
  readonly controlRef: RefObject<Control | null>;
  readonly saveRef: RefObject<HTMLButtonElement | null>;
  readonly edit: (draft: Draft) => void;
  /** Saves the typed draft. */
  readonly submit: () => void;
  /** Puts `draft` in the row and saves it at once. */
  readonly commit: (draft: Draft) => void;
  /** Saves the key as not set. */
  readonly restoreDefault: () => void;
  readonly cancel: () => void;
  readonly dismiss: () => void;
  readonly keepTheirs: () => void;
  readonly reviewOwn: () => void;
}
