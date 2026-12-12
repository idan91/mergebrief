import type {
  ConfigValueTypes,
  InstanceConfigKey,
  KeyLocation,
} from "types/instance-config";

/** A literal as the config file writes it: a number, a word or `true`. */
export interface ScalarConfigValue {
  readonly type: typeof ConfigValueTypes.SCALAR;
  readonly scalar: string | number | boolean;
}

/** Several literals, such as user ids or hosts; empty when the file sets an empty list. */
export interface ListConfigValue {
  readonly type: typeof ConfigValueTypes.LIST;
  readonly items: readonly string[];
}

/** A credential: the name of the environment variable that holds it, never its value. */
export interface VariableConfigValue {
  readonly type: typeof ConfigValueTypes.VARIABLE;
  readonly variable: string;
}

/** A value the server will not send: a secret a Connection holds, or a variable's name that does not have the shape of one and could be the secret itself. */
export interface WithheldConfigValue {
  readonly type: typeof ConfigValueTypes.WITHHELD;
}

export type ConfigValueView =
  | ScalarConfigValue
  | ListConfigValue
  | VariableConfigValue
  | WithheldConfigValue;

/** One key of the Instance config: where its value in effect lives and what it is. */
export interface InstanceConfigKeyView {
  readonly key: InstanceConfigKey;
  readonly livesIn: KeyLocation;
  /** Absent when the key is unset and unset has a meaning of its own, or when the generator applies a default the server does not hold. */
  readonly value?: ConfigValueView;
  /** The config file's dotted key that is still set though this key moved to the database. The file's line is no longer read. */
  readonly leftover?: string;
  /** The environment variable that is still set though a Connection holds this key. The variable is no longer read. */
  readonly leftoverVariable?: string;
}

/** What `read-instance-config` answers: every key that applies to this Instance, in no particular order. */
export interface InstanceConfigView {
  /** The Instance settings revision this read is at. A single-value save sends it back as `readRevision`. */
  readonly revision: string;
  /** The generator providers this Instance can run, in the order a picker lists them: the API providers, then the CLI providers, which the shipped image leaves out. */
  readonly generatorProviders: readonly string[];
  readonly keys: readonly InstanceConfigKeyView[];
}
