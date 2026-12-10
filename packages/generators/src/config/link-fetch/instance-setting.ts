// Link fetching as Instance settings: the mode and the budget as values, and
// each allowlisted host as an entry of one list, read back through the check
// the config file and a save run. A stored value that does not parse never
// widens fetching: the whole policy reads as off.
import type { z } from "zod/v4";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
} from "types/instance-config";
import { LinkFetchModes, type LinkFetchPolicy } from "types/link-fetch";
import {
  DEFAULT_MAX_TOTAL_CHARS,
  linkFetchBlockSchema,
  linkFetchModeSchema,
  maxTotalCharsSchema,
} from "./schemas";

const MODE_KEY = InstanceConfigKeys.LINK_FETCH_MODE;
const HOSTS_KEY = InstanceConfigKeys.LINK_FETCH_HOSTS;
const MAX_CHARS_KEY = InstanceConfigKeys.LINK_FETCH_MAX_CHARS;

/** What a reading fetches nothing under: a stored value that does not parse. */
const FETCH_NOTHING: LinkFetchPolicy = {
  mode: LinkFetchModes.OFF,
  hosts: [],
  maxTotalChars: DEFAULT_MAX_TOTAL_CHARS,
};

/** The parts of an Instance settings reading link fetching is read from. */
export interface StoredLinkFetchSource {
  readonly settings: ReadonlyMap<string, unknown>;
  readonly entries: ReadonlyMap<
    string,
    readonly { readonly entryKey: string }[]
  >;
}

export interface StoredLinkFetch {
  /** Off when any key is unreadable; a key with no row reads its default. */
  readonly policy: LinkFetchPolicy;
  /** The keys whose stored value does not parse, for the reader to log; never a value. */
  readonly unreadableKeys: readonly InstanceConfigKey[];
}

/** What the first boot copies: the policy in effect, a default included. */
export interface LinkFetchSeeds {
  readonly values: readonly (readonly [
    key: InstanceConfigKey,
    value: string | number,
  ])[];
  readonly hosts: {
    readonly listKey: InstanceConfigKey;
    readonly entries: readonly {
      readonly entryKey: string;
      readonly value: null;
    }[];
  };
}

export function listLinkFetchSeeds(policy: LinkFetchPolicy): LinkFetchSeeds {
  return {
    values: [
      [MODE_KEY, policy.mode],
      [MAX_CHARS_KEY, policy.maxTotalChars],
    ],
    hosts: {
      listKey: HOSTS_KEY,
      entries: policy.hosts.map((entryKey) => ({ entryKey, value: null })),
    },
  };
}

/** A stored value its schema passes; no row is `undefined`, a value it refuses is `null`. */
function readStoredValue<Value>(
  settings: ReadonlyMap<string, unknown>,
  key: InstanceConfigKey,
  schema: z.ZodType<Value>,
): Value | null | undefined {
  if (!settings.has(key)) {
    return undefined;
  }
  const parsed = schema.safeParse(settings.get(key));
  return parsed.success ? parsed.data : null;
}

function readUnreadable(key: InstanceConfigKey): StoredLinkFetch {
  return { policy: FETCH_NOTHING, unreadableKeys: [key] };
}

/**
 * The stored policy. No mode row reads as off: the first boot always copies
 * one, so a missing one is never read as the file's default of public. No
 * budget row reads its default (40,000 characters). Hosts are read only
 * under the allowlist, which needs one, so an allowlist whose hosts were
 * never copied reads as off too.
 */
export function readStoredLinkFetch(
  reading: StoredLinkFetchSource,
): StoredLinkFetch {
  const mode = readStoredValue(reading.settings, MODE_KEY, linkFetchModeSchema);
  if (mode === undefined) {
    return { policy: FETCH_NOTHING, unreadableKeys: [] };
  }
  if (mode === null) {
    return readUnreadable(MODE_KEY);
  }
  const maxTotalChars = readStoredValue(
    reading.settings,
    MAX_CHARS_KEY,
    maxTotalCharsSchema,
  );
  if (maxTotalChars === null) {
    return readUnreadable(MAX_CHARS_KEY);
  }

  const isAllowlist = mode === LinkFetchModes.ALLOWLIST;
  const stored = reading.entries.get(HOSTS_KEY) ?? [];
  const hosts = isAllowlist ? stored.map((entry) => entry.entryKey) : undefined;
  const parsed = linkFetchBlockSchema.safeParse({ mode, hosts, maxTotalChars });
  if (!parsed.success) {
    return readUnreadable(HOSTS_KEY);
  }
  const policy: LinkFetchPolicy = {
    mode: parsed.data.mode,
    hosts: parsed.data.hosts ?? [],
    maxTotalChars: parsed.data.maxTotalChars,
  };
  return { policy, unreadableKeys: [] };
}
