import { ConnectionTypes, InstanceConfigKeys } from "types";

import { IconNames } from "@web/components/Icon/types";
import {
  InstanceSectionIds,
  SecretKinds,
  SettingsTabIds,
  type ConnectionService,
  type SettingsSearch,
} from "./types";

/** Opens the Instance tab's Generation sub-tab, where explanations are turned on. */
export const OPEN_GENERATION_SEARCH = {
  tab: SettingsTabIds.INSTANCE,
  section: InstanceSectionIds.GENERATION,
} as const satisfies SettingsSearch;

/** How often the Connections read asks again while a saved key waits for its check. */
export const CONNECTIONS_POLL_MS = 3000;

/** How long the failing-key band's Connections read stays fresh before a focus or a navigation reads it again. */
export const CONNECTION_NOTICE_STALE_MS = 60_000;

/** The model providers, in the Connections list's order. */
export const MODEL_PROVIDERS: readonly ConnectionService[] = [
  {
    type: ConnectionTypes.ANTHROPIC,
    configKey: InstanceConfigKeys.ANTHROPIC_KEY,
    name: "Anthropic",
    mark: IconNames.ANTHROPIC,
    secretKind: SecretKinds.KEY,
    purposeKey: "instance.connections.detail.purpose",
  },
  {
    type: ConnectionTypes.OPENROUTER,
    configKey: InstanceConfigKeys.OPENROUTER_KEY,
    name: "OpenRouter",
    mark: IconNames.OPENROUTER,
    secretKind: SecretKinds.KEY,
    purposeKey: "instance.connections.detail.purpose",
  },
  {
    type: ConnectionTypes.OPENAI,
    configKey: InstanceConfigKeys.OPENAI_KEY,
    name: "OpenAI",
    mark: IconNames.OPENAI,
    secretKind: SecretKinds.KEY,
    purposeKey: "instance.connections.detail.purpose",
  },
];

/** The ticket trackers whose token an Operator connects, after the model providers. */
export const TRACKER_SERVICES: readonly ConnectionService[] = [
  {
    type: ConnectionTypes.NOTION,
    configKey: InstanceConfigKeys.NOTION_TOKEN,
    name: "Notion",
    mark: IconNames.NOTION,
    secretKind: SecretKinds.TOKEN,
    purposeKey: "instance.connections.purpose.notion",
  },
  {
    type: ConnectionTypes.JIRA,
    configKey: InstanceConfigKeys.JIRA_TOKEN,
    name: "Jira",
    mark: IconNames.JIRA,
    secretKind: SecretKinds.TOKEN,
    purposeKey: "instance.connections.purpose.jira",
  },
];

/** The URL fallback token's Connection: the GitHub token that reads pull requests added by URL for the account that owns it. */
export const GITHUB_SERVICE: ConnectionService = {
  type: ConnectionTypes.GITHUB,
  configKey: InstanceConfigKeys.URL_FALLBACK_TOKEN,
  name: "GitHub",
  mark: IconNames.GITHUB_MARK,
  secretKind: SecretKinds.GITHUB_TOKEN,
  purposeKey: "instance.connections.purpose.github",
};

/** Every service with a Connection, in the list's order. */
export const CONNECTION_SERVICES: readonly ConnectionService[] = [
  ...MODEL_PROVIDERS,
  ...TRACKER_SERVICES,
  GITHUB_SERVICE,
];
