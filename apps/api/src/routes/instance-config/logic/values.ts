import type {
  ConfigValueView,
  InstanceConfigKeyView,
  ListConfigValue,
  ScalarConfigValue,
} from "contract";
import type { CredentialVariable } from "generators/instance-config";
import {
  ConfigValueTypes,
  KeyLocations,
  type InstanceConfigKey,
} from "types/instance-config";

/** What every group's builder reads to say where a key lives. */
export interface KeyContext {
  readonly fileKeys: ReadonlySet<string>;
}

/** A routing option's name is lowercase words joined by `_`; a key has digits, capitals or `-`. */
const OPTION_NAME = /^[a-z]{1,32}(?:_[a-z]{1,32}){0,4}$/;
const FLOW_TRUE = "on";
const WEB_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);

/** `path` is the key's dotted path in the file; null for a key only the environment sets. */
export function describeKey(
  context: KeyContext,
  key: InstanceConfigKey,
  path: string | null,
  value?: ConfigValueView,
): InstanceConfigKeyView {
  const livesIn =
    path !== null && context.fileKeys.has(path)
      ? KeyLocations.FILE
      : KeyLocations.DEFAULT;
  return value === undefined ? { key, livesIn } : { key, livesIn, value };
}

/** A key the server's environment alone sets: no file line and no page can change it. */
export function describeEnvironmentKey(
  key: InstanceConfigKey,
  value: ConfigValueView,
): InstanceConfigKeyView {
  return { key, livesIn: KeyLocations.ENVIRONMENT, value };
}

/**
 * A key that moved to Instance settings: its value is the database's, and
 * `path` rides along as the leftover when the file still sets it.
 */
export function describeMovedKey(
  context: KeyContext,
  key: InstanceConfigKey,
  path: string,
  value?: ConfigValueView,
): InstanceConfigKeyView {
  const livesIn = KeyLocations.DATABASE;
  const moved =
    value === undefined ? { key, livesIn } : { key, livesIn, value };
  return context.fileKeys.has(path) ? { ...moved, leftover: path } : moved;
}

/**
 * A key the Instance settings hold whose file line names no leftover: the
 * file's own schema requires the line, so the page never asks for its removal.
 */
export function describeStoredKey(
  key: InstanceConfigKey,
  value?: ConfigValueView,
): InstanceConfigKeyView {
  const livesIn = KeyLocations.DATABASE;
  return value === undefined ? { key, livesIn } : { key, livesIn, value };
}

/** A value only where there is one: an absent key carries no value on the wire. */
export function toOptional<Value>(
  value: Value | undefined,
  build: (defined: Value) => ConfigValueView,
): ConfigValueView | undefined {
  return value === undefined ? undefined : build(value);
}

export function toScalar(scalar: string | number | boolean): ScalarConfigValue {
  return { type: ConfigValueTypes.SCALAR, scalar };
}

export function toList(items: Iterable<string>): ListConfigValue {
  return { type: ConfigValueTypes.LIST, items: [...items] };
}

/** A set of GitHub ids, in ascending order so a reload reads the same. */
export function toIdList(ids: ReadonlySet<bigint>): ListConfigValue {
  const sorted = [...ids].toSorted((left, right) => (left < right ? -1 : 1));
  return toList(sorted.map(String));
}

/** A credential names its variable, never its value; a name not shaped like one is withheld. */
export function toVariable(credential: CredentialVariable): ConfigValueView {
  if (credential.name === undefined) {
    return { type: ConfigValueTypes.WITHHELD };
  }
  return { type: ConfigValueTypes.VARIABLE, variable: credential.name };
}

/**
 * A URL as origin and path alone: the user, password, query and fragment
 * can each carry a credential. Text that is no URL is withheld whole.
 */
export function toAddress(text: string): ConfigValueView {
  const url = URL.parse(text);
  if (url === null || !WEB_PROTOCOLS.has(url.protocol)) {
    return { type: ConfigValueTypes.WITHHELD };
  }
  return toScalar(`${url.origin}${url.pathname}`);
}

/** Option names only, never their values; a name shaped like anything else is left out. */
export function toOptionNames(
  options: Record<string, unknown>,
): ListConfigValue {
  return toList(Object.keys(options).filter((name) => OPTION_NAME.test(name)));
}

/** Write a parsed value back in YAML flow style: `true` reads as the file's `on`. */
export function renderFlow(value: unknown): string {
  if (value === true) {
    return FLOW_TRUE;
  }
  if (Array.isArray(value)) {
    return `[${value.map(renderFlow).join(", ")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const fields = Object.entries(value).map(
      ([field, inner]) => `${field}: ${renderFlow(inner)}`,
    );
    return fields.length === 0 ? "{}" : `{ ${fields.join(", ")} }`;
  }
  return String(value);
}
