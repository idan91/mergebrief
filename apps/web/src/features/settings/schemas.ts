import { combinedPolicySchema } from "brief-core/combined-policy";
import { TriggerConditionsTryOutcomes } from "contract";
import { z } from "zod/v4";
import {
  ConfigValueTypes,
  ConnectionStates,
  ConnectionTypes,
  DailyCaps,
  InstanceConfigKeys,
  KeyLocations,
  LinkFetchModes,
  Providers,
  TicketTrackers,
  TriggerConditionKinds,
  type StoredConditionValue,
  type StoredTriggerConditions,
} from "types";

import { unmetPlainConditionSchema } from "@web/features/pulls/schemas";
import { buildOpenEnumSchema } from "@web/utils/open-enum";
import { UnknownValues } from "@web/utils/open-enum/types";
import { isRecord } from "@web/utils/typeGuards";

export const listReposSchema = z
  .object({
    repos: z
      .array(
        z
          .object({
            repoId:
              combinedPolicySchema.shape.repositories.element.shape.repoId,
            fullName: z.string().min(1),
          })
          .readonly(),
      )
      .readonly(),
  })
  .readonly();

export const spendViewSchema = z
  .object({
    startedRuns: z.number(),
    cap: z.number().exactOptional(),
    largeRuns: z
      .object({ runs: z.number(), units: z.number() })
      .readonly()
      .exactOptional(),
    dayStartedAt: z.string(),
    resetsAt: z.string(),
  })
  .readonly();

const KNOWN_VALUE_TYPES: ReadonlySet<string> = new Set(
  Object.values(ConfigValueTypes),
);

/** A value type this bundle predates reads as `unknown` with no fields, whatever it carried. */
function readKnownValueType(value: unknown): unknown {
  const typed = isRecord(value) && typeof value["type"] === "string";
  if (!typed || KNOWN_VALUE_TYPES.has(String(value["type"]))) {
    return value;
  }
  return { type: UnknownValues.UNKNOWN };
}

const configValueSchema = z.preprocess(
  readKnownValueType,
  z.discriminatedUnion("type", [
    z
      .object({
        type: z.literal(ConfigValueTypes.SCALAR),
        scalar: z.union([z.string(), z.number(), z.boolean()]),
      })
      .readonly(),
    z
      .object({
        type: z.literal(ConfigValueTypes.LIST),
        items: z.array(z.string()).readonly(),
      })
      .readonly(),
    z
      .object({
        type: z.literal(ConfigValueTypes.VARIABLE),
        variable: z.string(),
      })
      .readonly(),
    z.object({ type: z.literal(ConfigValueTypes.WITHHELD) }).readonly(),
    z.object({ type: z.literal(UnknownValues.UNKNOWN) }).readonly(),
  ]),
);

/** A key, a location or a value type this bundle predates reads `unknown`; none fails the list. */
export const instanceConfigSchema = z
  .object({
    revision: z.string(),
    generatorProviders: z.array(buildOpenEnumSchema(Providers)).readonly(),
    keys: z
      .array(
        z
          .object({
            key: buildOpenEnumSchema(InstanceConfigKeys),
            livesIn: buildOpenEnumSchema(KeyLocations),
            value: configValueSchema.exactOptional(),
            leftover: z.string().exactOptional(),
            leftoverVariable: z.string().exactOptional(),
          })
          .readonly(),
      )
      .readonly(),
  })
  .readonly();

const allowedEntrySchema = z
  .object({
    id: z.string(),
    githubId: z.string(),
    login: z.string().exactOptional(),
  })
  .readonly();

export const allowedListsSchema = z
  .object({
    revision: z.string(),
    users: z.array(allowedEntrySchema).readonly(),
    accounts: z.array(allowedEntrySchema).readonly(),
  })
  .readonly();

export const allowedPersonSchema = z
  .object({
    githubId: z.string(),
    login: z.string(),
    name: z.string().exactOptional(),
    avatarUrl: z.string(),
  })
  .readonly();

export const allowedAccountCandidatesSchema = z
  .object({
    accounts: z
      .array(
        z
          .object({
            githubId: z.string(),
            login: z.string(),
            avatarUrl: z.string().exactOptional(),
          })
          .readonly(),
      )
      .readonly(),
  })
  .readonly();

export const allowedEntryAddedSchema = z
  .object({ revision: z.string(), entry: allowedEntrySchema })
  .readonly();

export const allowedEntryRemovedSchema = z
  .object({ revision: z.string() })
  .readonly();

export const dailyCapSavedSchema = z
  .object({
    revision: z.string(),
    value: z.union([z.number(), z.literal(DailyCaps.UNLIMITED)]),
  })
  .readonly();

export const draftDebounceSavedSchema = z
  .object({ revision: z.string(), value: z.number().nullable() })
  .readonly();

export const linkFetchSavedSchema = z
  .object({
    revision: z.string(),
    value: z
      .object({
        mode: z.enum(LinkFetchModes),
        hosts: z.array(z.string()).readonly(),
        maxTotalChars: z.number(),
      })
      .readonly(),
  })
  .readonly();

export const attachmentLimitsSavedSchema = z
  .object({
    revision: z.string(),
    value: z
      .object({
        quotaFiles: z.number(),
        quotaMb: z.number(),
        quotaWindowMinutes: z.number(),
        mediaMaxMb: z.number(),
      })
      .readonly(),
  })
  .readonly();

/** A retention window in days, or `null` for keep forever. */
export const retentionSavedSchema = z
  .object({ revision: z.string(), value: z.number().nullable() })
  .readonly();

export const updateCheckSavedSchema = z
  .object({ revision: z.string(), value: z.boolean() })
  .readonly();

export const jiraLinkHostsSavedSchema = z
  .object({ revision: z.string(), hosts: z.array(z.string()).readonly() })
  .readonly();

/** One saved secret's row; a type or a state this bundle predates reads `unknown`, so no row fails the list. */
export const connectionSchema = z
  .object({
    id: z.string(),
    type: buildOpenEnumSchema(ConnectionTypes),
    host: z.string(),
    state: buildOpenEnumSchema(ConnectionStates),
    lastFour: z.string(),
    setBy: z.string().exactOptional(),
    setAt: z.string(),
    lastCheckAt: z.string().exactOptional(),
    lastCheckError: z.string().exactOptional(),
    retiredAt: z.string().exactOptional(),
    site: z.string().exactOptional(),
  })
  .readonly();

export const connectionsSchema = z
  .object({ connections: z.array(connectionSchema).readonly() })
  .readonly();

/** A save of the generator form; the page reads only the revision now stored. */
export const generatorSavedSchema = z
  .object({ revision: z.string() })
  .readonly();

const providerModelSchema = z
  .object({
    id: z.string(),
    displayName: z.string().exactOptional(),
    isLead: z.boolean(),
  })
  .readonly();

/** One page of a provider's stored models: what the Model field shows of it. */
export const providerModelsSchema = z
  .object({
    refreshedAt: z.string().nullable(),
    hasList: z.boolean(),
    items: z.array(providerModelSchema).readonly(),
    nextOffset: z.number().nullable(),
  })
  .readonly();

/** One value of the stored trigger conditions block, in the config file's shape. */
const storedConditionValueSchema: z.ZodType<StoredConditionValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.array(storedConditionValueSchema).readonly(),
    z.record(z.string(), storedConditionValueSchema).readonly(),
  ]),
);

const storedTriggerConditionsSchema: z.ZodType<StoredTriggerConditions> =
  z.union([
    z.string(),
    z.record(z.string(), storedConditionValueSchema).readonly(),
  ]);

/** The instance's trigger conditions as read and as a save answers them; the page checks the block with the save's own parser. */
export const triggerConditionsViewSchema = z
  .object({
    revision: z.string(),
    value: storedTriggerConditionsSchema.nullable(),
    unreadable: z.boolean(),
  })
  .readonly();

/** The open pull requests a draft can be tried on, newest push first. */
export const triggerConditionPullsSchema = z
  .object({
    pulls: z
      .array(
        z
          .object({
            repoId: z.string(),
            prNumber: z.number(),
            repoSlug: z.string().nullable(),
            title: z.string().nullable(),
            pushedAt: z.string(),
          })
          .readonly(),
      )
      .readonly(),
  })
  .readonly();

const triedConditionSchema = z
  .object({
    kind: z.enum(TriggerConditionKinds),
    inAny: z.boolean(),
    met: z.boolean(),
    unmet: z.array(unmetPlainConditionSchema).readonly(),
  })
  .readonly();

function isReadableUnmet(entry: unknown): boolean {
  return z.safeParse(unmetPlainConditionSchema, entry).success;
}

/** One tried condition with the unmet items this bundle reads, or nothing when the condition itself is one it predates. */
function keepReadableTriedCondition(entry: unknown): unknown[] {
  if (!isRecord(entry)) {
    return [];
  }
  const unmet = entry["unmet"];
  const kept = Array.isArray(unmet)
    ? { ...entry, unmet: unmet.filter(isReadableUnmet) }
    : entry;
  return z.safeParse(triedConditionSchema, kept).success ? [kept] : [];
}

/** A condition kind or an unmet item this bundle predates drops alone, so the rest of the answer still reads. */
function keepReadableTriedConditions(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value["conditions"])) {
    return value;
  }
  return {
    ...value,
    conditions: value["conditions"].flatMap(keepReadableTriedCondition),
  };
}

/** A draft tried on a pull request's head: the outcome and each condition, judged on its own. */
export const triedPullSchema = z.preprocess(
  keepReadableTriedConditions,
  z
    .object({
      headSha: z.string(),
      outcome: buildOpenEnumSchema(TriggerConditionsTryOutcomes),
      conditions: z.array(triedConditionSchema).readonly(),
    })
    .readonly(),
);

/** One stored tracker; an entry of a kind this bundle predates drops alone. */
const trackerEntrySchema = z
  .object({
    id: z.string(),
    tracker: z
      .discriminatedUnion("kind", [
        z.object({
          kind: z.literal(TicketTrackers.NOTION),
          keyPrefix: z.string(),
          databaseId: z.string(),
        }),
        z.object({
          kind: z.literal(TicketTrackers.JIRA),
          projectKeys: z.array(z.string()).readonly(),
        }),
        z.object({
          kind: z.literal(TicketTrackers.GITHUB),
          issuesRepo: z.string().exactOptional(),
        }),
      ])
      .readonly(),
  })
  .readonly();

function keepReadableTrackers(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value["entries"])) {
    return value;
  }
  const entries = value["entries"].filter(
    (entry) => z.safeParse(trackerEntrySchema, entry).success,
  );
  return { ...value, entries };
}

export const trackersViewSchema = z.preprocess(
  keepReadableTrackers,
  z
    .object({
      revision: z.string(),
      entries: z.array(trackerEntrySchema).readonly(),
      siblingRepos: z.boolean(),
    })
    .readonly(),
);

export const trackerSavedSchema = z
  .object({ revision: z.string(), entry: trackerEntrySchema })
  .readonly();

export const trackerRemovedSchema = z
  .object({ revision: z.string() })
  .readonly();

export const combinedSavedSchema = z
  .object({
    revision: z.string().regex(/^(0|[1-9][0-9]*)$/),
    value: combinedPolicySchema,
  })
  .readonly();
export const combinedReadingSchema = combinedSavedSchema
  .unwrap()
  .extend({
    value: combinedPolicySchema
      .nullable()
      .transform((value) => value ?? undefined),
  })
  .readonly();
