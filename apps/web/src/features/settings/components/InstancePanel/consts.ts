import type { TranslationKey } from "i18n";
import { InstanceConfigKeys, type InstanceConfigKey } from "types";

import { IconNames } from "@web/components/Icon/types";
import { InstanceSectionIds } from "../../types";
import { InstanceEditors, type InstanceSection } from "./types";

export const FULL_PERCENT = 100;
export const NEAR_CAP_SHARE = 0.8;
export const MS_PER_MINUTE = 60_000;
export const MINUTES_PER_HOUR = 60;

export const SPEND_HEADING_ID = "spend-heading";

/** Every Instance sub-tab, in tab order, and the rows each one shows. */
export const INSTANCE_SECTIONS: readonly InstanceSection[] = [
  {
    id: InstanceSectionIds.OVERVIEW,
    icon: IconNames.LIST_BULLETS,
    labelKey: "instance.sections.overview",
    groups: [
      { id: "cap", keys: [], editedKeys: [InstanceConfigKeys.DAILY_CAP] },
      {
        id: "updates",
        icon: IconNames.ARROWS_CLOCKWISE,
        headingKey: "instance.groups.updates",
        keys: [],
        editedKeys: [InstanceConfigKeys.UPDATE_CHECK],
      },
    ],
    hostKeys: [InstanceConfigKeys.UPDATE_CHECK_URL],
  },
  {
    id: InstanceSectionIds.CONNECTIONS,
    icon: IconNames.LINK,
    labelKey: "instance.sections.connections",
    groups: [
      {
        id: "connections",
        keys: [InstanceConfigKeys.JIRA_LINK_HOSTS, InstanceConfigKeys.TRACKERS],
        editor: InstanceEditors.CONNECTIONS,
      },
      {
        id: "links",
        headingKey: "instance.groups.links",
        keys: [
          InstanceConfigKeys.LINK_FETCH_MODE,
          InstanceConfigKeys.LINK_FETCH_HOSTS,
          InstanceConfigKeys.LINK_FETCH_MAX_CHARS,
        ],
        editor: InstanceEditors.LINK_FETCH,
      },
    ],
    hostKeys: [InstanceConfigKeys.SIBLING_REPOS],
  },
  {
    id: InstanceSectionIds.GENERATION,
    icon: IconNames.GEAR,
    labelKey: "instance.sections.generation",
    groups: [
      {
        id: "generator",
        icon: IconNames.GEAR,
        headingKey: "instance.groups.generator",
        editor: InstanceEditors.GENERATOR,
        keys: [
          InstanceConfigKeys.PROVIDER,
          InstanceConfigKeys.MODEL,
          InstanceConfigKeys.EFFORT,
        ],
        editedKeys: [InstanceConfigKeys.FULL_REGENERATION],
        advancedKeys: [
          InstanceConfigKeys.DETAIL_CONCURRENCY,
          InstanceConfigKeys.HUGE_SPAN_RATIO,
          InstanceConfigKeys.REVISION_NARRATIVE,
          InstanceConfigKeys.FORCE_MULTI_CALL,
          InstanceConfigKeys.HARD_TIMEOUT,
          InstanceConfigKeys.INACTIVITY_TIMEOUT,
          InstanceConfigKeys.KILL_GRACE,
        ],
      },
      {
        id: "triggers",
        icon: IconNames.LIST_CHECKS,
        headingKey: "instance.groups.triggers",
        editor: InstanceEditors.TRIGGER_CONDITIONS,
        keys: [InstanceConfigKeys.TRIGGER_CONDITIONS],
        editedKeys: [InstanceConfigKeys.DRAFT_DEBOUNCE],
      },
    ],
    hostKeys: [
      InstanceConfigKeys.BASE_URL,
      InstanceConfigKeys.COMMAND,
      InstanceConfigKeys.PROVIDER_ROUTING,
      InstanceConfigKeys.REFERER,
      InstanceConfigKeys.TITLE,
    ],
  },
  {
    id: InstanceSectionIds.ACCESS,
    icon: IconNames.USERS,
    labelKey: "instance.sections.access",
    groups: [
      {
        id: "accounts",
        headingKey: "instance.key.allowedAccounts",
        keys: [InstanceConfigKeys.ALLOWED_ACCOUNTS],
        editor: InstanceEditors.ALLOWED_ACCOUNTS,
      },
      {
        id: "people",
        headingKey: "instance.key.allowedUsers",
        keys: [InstanceConfigKeys.ALLOWED_USERS],
        editor: InstanceEditors.ALLOWED_PEOPLE,
      },
    ],
    hostKeys: [
      InstanceConfigKeys.OPERATORS,
      InstanceConfigKeys.SETTINGS_PASSPHRASE,
    ],
  },
  {
    id: InstanceSectionIds.DATA,
    icon: IconNames.STACK,
    labelKey: "instance.sections.data",
    groups: [
      {
        id: "attachments",
        icon: IconNames.IMAGE,
        headingKey: "instance.groups.attachments",
        editor: InstanceEditors.ATTACHMENTS,
        keys: [
          InstanceConfigKeys.ATTACHMENT_FILES,
          InstanceConfigKeys.ATTACHMENT_MEGABYTES,
          InstanceConfigKeys.ATTACHMENT_WINDOW,
          InstanceConfigKeys.MEDIA_MAX_MEGABYTES,
        ],
      },
      {
        id: "retention",
        icon: IconNames.CLOCK,
        headingKey: "instance.groups.retention",
        keys: [],
        editedKeys: [
          InstanceConfigKeys.PULL_REQUEST_RETENTION,
          InstanceConfigKeys.AUDIT_RETENTION,
        ],
      },
    ],
    hostKeys: [InstanceConfigKeys.AUDIT_PRIVATE_WRITES],
  },
];

/** Each key's row label. */
export const KEY_LABELS: Readonly<Record<InstanceConfigKey, TranslationKey>> = {
  [InstanceConfigKeys.DAILY_CAP]: "instance.key.dailyCap",
  [InstanceConfigKeys.UPDATE_CHECK]: "instance.key.updateCheck",
  [InstanceConfigKeys.UPDATE_CHECK_URL]: "instance.key.updateCheckUrl",
  [InstanceConfigKeys.OPERATORS]: "instance.key.operators",
  [InstanceConfigKeys.ALLOWED_USERS]: "instance.key.allowedUsers",
  [InstanceConfigKeys.ALLOWED_ACCOUNTS]: "instance.key.allowedAccounts",
  [InstanceConfigKeys.SETTINGS_PASSPHRASE]: "instance.key.settingsPassphrase",
  [InstanceConfigKeys.PROVIDER]: "instance.key.provider",
  [InstanceConfigKeys.MODEL]: "instance.key.model",
  [InstanceConfigKeys.EFFORT]: "instance.key.effort",
  [InstanceConfigKeys.FULL_REGENERATION]: "instance.key.fullRegeneration",
  [InstanceConfigKeys.BASE_URL]: "instance.key.baseUrl",
  [InstanceConfigKeys.COMMAND]: "instance.key.command",
  [InstanceConfigKeys.PROVIDER_ROUTING]: "instance.key.providerRouting",
  [InstanceConfigKeys.REFERER]: "instance.key.referer",
  [InstanceConfigKeys.TITLE]: "instance.key.title",
  [InstanceConfigKeys.HARD_TIMEOUT]: "instance.key.hardTimeout",
  [InstanceConfigKeys.INACTIVITY_TIMEOUT]: "instance.key.inactivityTimeout",
  [InstanceConfigKeys.KILL_GRACE]: "instance.key.killGrace",
  [InstanceConfigKeys.DETAIL_CONCURRENCY]: "instance.key.detailConcurrency",
  [InstanceConfigKeys.HUGE_SPAN_RATIO]: "instance.key.hugeSpanRatio",
  [InstanceConfigKeys.REVISION_NARRATIVE]: "instance.key.revisionNarrative",
  [InstanceConfigKeys.FORCE_MULTI_CALL]: "instance.key.forceMultiCall",
  [InstanceConfigKeys.TRIGGER_CONDITIONS]: "instance.key.triggerConditions",
  [InstanceConfigKeys.DRAFT_DEBOUNCE]: "instance.key.draftDebounce",
  [InstanceConfigKeys.ANTHROPIC_KEY]: "instance.key.anthropicKey",
  [InstanceConfigKeys.OPENAI_KEY]: "instance.key.openaiKey",
  [InstanceConfigKeys.OPENROUTER_KEY]: "instance.key.openrouterKey",
  [InstanceConfigKeys.NOTION_TOKEN]: "instance.key.notionToken",
  [InstanceConfigKeys.JIRA_TOKEN]: "instance.key.jiraToken",
  [InstanceConfigKeys.JIRA_EMAIL]: "instance.key.jiraEmail",
  [InstanceConfigKeys.JIRA_SITE]: "instance.key.jiraSite",
  [InstanceConfigKeys.JIRA_LINK_HOSTS]: "instance.key.jiraLinkHosts",
  [InstanceConfigKeys.URL_FALLBACK_TOKEN]: "instance.key.urlFallbackToken",
  [InstanceConfigKeys.TRACKERS]: "instance.key.trackers",
  [InstanceConfigKeys.SIBLING_REPOS]: "instance.key.siblingRepos",
  [InstanceConfigKeys.LINK_FETCH_MODE]: "instance.key.linkFetchMode",
  [InstanceConfigKeys.LINK_FETCH_HOSTS]: "instance.key.linkFetchHosts",
  [InstanceConfigKeys.LINK_FETCH_MAX_CHARS]: "instance.key.linkFetchMaxChars",
  [InstanceConfigKeys.ATTACHMENT_FILES]: "instance.key.attachmentFiles",
  [InstanceConfigKeys.ATTACHMENT_MEGABYTES]: "instance.key.attachmentMegabytes",
  [InstanceConfigKeys.ATTACHMENT_WINDOW]: "instance.key.attachmentWindow",
  [InstanceConfigKeys.MEDIA_MAX_MEGABYTES]: "instance.key.mediaMaxMegabytes",
  [InstanceConfigKeys.PULL_REQUEST_RETENTION]:
    "instance.key.pullRequestRetention",
  [InstanceConfigKeys.AUDIT_RETENTION]: "instance.key.auditRetention",
  [InstanceConfigKeys.AUDIT_PRIVATE_WRITES]: "instance.key.auditPrivateWrites",
};

/** The list keys whose every item is a whole entry, shown one to a line. */
export const LINE_LIST_KEYS: ReadonlySet<InstanceConfigKey> = new Set([
  InstanceConfigKeys.TRIGGER_CONDITIONS,
]);

/** What a key with no value means, where it means more than "not set". */
export const UNSET_LABELS: Readonly<
  Partial<Record<InstanceConfigKey, TranslationKey>>
> = {
  [InstanceConfigKeys.MODEL]: "instance.value.builtIn",
  [InstanceConfigKeys.EFFORT]: "instance.value.builtIn",
  [InstanceConfigKeys.FULL_REGENERATION]: "instance.value.builtIn",
  [InstanceConfigKeys.BASE_URL]: "instance.value.providerAddress",
  [InstanceConfigKeys.HARD_TIMEOUT]: "instance.value.builtIn",
  [InstanceConfigKeys.INACTIVITY_TIMEOUT]: "instance.value.builtIn",
  [InstanceConfigKeys.KILL_GRACE]: "instance.value.builtIn",
  [InstanceConfigKeys.DETAIL_CONCURRENCY]: "instance.value.builtIn",
  [InstanceConfigKeys.HUGE_SPAN_RATIO]: "instance.value.builtIn",
  [InstanceConfigKeys.REVISION_NARRATIVE]: "instance.value.builtIn",
  [InstanceConfigKeys.FORCE_MULTI_CALL]: "instance.value.builtIn",
  [InstanceConfigKeys.TRIGGER_CONDITIONS]: "instance.value.none",
  [InstanceConfigKeys.DRAFT_DEBOUNCE]: "instance.value.noWait",
  [InstanceConfigKeys.NOTION_TOKEN]: "instance.value.notSetUp",
  [InstanceConfigKeys.JIRA_TOKEN]: "instance.value.notSetUp",
  [InstanceConfigKeys.JIRA_EMAIL]: "instance.value.notSetUp",
  [InstanceConfigKeys.JIRA_SITE]: "instance.value.notSetUp",
  [InstanceConfigKeys.JIRA_LINK_HOSTS]: "instance.value.none",
  [InstanceConfigKeys.LINK_FETCH_HOSTS]: "instance.value.none",
  [InstanceConfigKeys.PULL_REQUEST_RETENTION]: "instance.value.forever",
  [InstanceConfigKeys.AUDIT_RETENTION]: "instance.value.forever",
};
