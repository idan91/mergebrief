import {
  InstanceConfigKeys,
  type InstanceConfigKey,
  type Provider,
} from "types";

import type { UnknownValue } from "@web/utils/open-enum/types";
import type { InstanceConfigEntry, TriggerView } from "../../../../types";
import { AllowedAccounts } from "../../AllowedAccounts";
import { AllowedPeople } from "../../AllowedPeople";
import { AttachmentLimitsEditor } from "../../AttachmentLimitsEditor";
import { readAttachmentLimits } from "../../AttachmentLimitsEditor/utils";
import { ConfigGroup } from "../../ConfigGroup";
import { ConnectionList } from "../../ConnectionList";
import { GeneratorForm } from "../../GeneratorForm";
import { readGeneratorChoice } from "../../GeneratorForm/utils";
import { JiraLinkHostsEditor } from "../../JiraLinkHostsEditor";
import { readJiraLinkHosts } from "../../JiraLinkHostsEditor/utils";
import { LinkFetchEditor } from "../../LinkFetchEditor";
import { readLinkFetchValue } from "../../LinkFetchEditor/utils";
import type { SettingSaver } from "../../setting-save/types";
import { TriggerConditions } from "../../TriggerConditions";
import { InstanceEditors, type InstanceGroup } from "../../types";

export interface EditorGroupProps {
  group: InstanceGroup;
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
  revision: string;
  generatorProviders: readonly (Provider | UnknownValue)[];
  shown: boolean;
  saver: SettingSaver;
  refreshConfig: () => Promise<boolean>;
}

export interface SectionGroupProps extends EditorGroupProps {
  /** The trigger conditions view the address names. */
  triggerView: TriggerView | undefined;
  onTriggerViewChange: ((view: TriggerView) => void) | undefined;
}

/** The keys the generator form saves. */
const GENERATOR_FORM_KEYS: ReadonlySet<InstanceConfigKey> = new Set([
  InstanceConfigKeys.PROVIDER,
  InstanceConfigKeys.MODEL,
  InstanceConfigKeys.EFFORT,
]);

/** The generator group: its form over the rows it does not save, or every row where this bundle cannot read the choice. */
function GeneratorGroup({
  group,
  entries,
  revision,
  generatorProviders,
  shown,
  saver,
  refreshConfig,
}: EditorGroupProps) {
  const choice = readGeneratorChoice([...entries.values()]);
  if (choice === undefined) {
    return (
      <ConfigGroup
        entries={entries}
        group={group}
        refreshConfig={refreshConfig}
        revision={revision}
        saver={saver}
      />
    );
  }
  const rest = group.keys.filter((key) => !GENERATOR_FORM_KEYS.has(key));
  return (
    <ConfigGroup
      entries={entries}
      group={{ ...group, keys: rest }}
      lead={
        <GeneratorForm
          providers={generatorProviders}
          refreshConfig={refreshConfig}
          saved={{ value: choice.value, revision }}
          saver={saver}
          shown={shown}
        />
      }
      refreshConfig={refreshConfig}
      revision={revision}
      saver={saver}
    />
  );
}

/** The trigger conditions form over the group's other rows, or every row where the server sent no block key. */
function TriggerGroup({
  group,
  entries,
  revision,
  shown,
  triggerView,
  onTriggerViewChange,
  saver,
  refreshConfig,
}: SectionGroupProps) {
  const block = entries.get(InstanceConfigKeys.TRIGGER_CONDITIONS);
  if (block === undefined) {
    return (
      <ConfigGroup
        entries={entries}
        group={group}
        refreshConfig={refreshConfig}
        revision={revision}
        saver={saver}
      />
    );
  }
  const rest = group.keys.filter(
    (key) => key !== InstanceConfigKeys.TRIGGER_CONDITIONS,
  );
  return (
    <ConfigGroup
      entries={entries}
      group={{ ...group, keys: rest }}
      lead={
        <TriggerConditions
          saver={saver}
          shown={shown}
          view={triggerView}
          onViewChange={onTriggerViewChange}
        />
      }
      refreshConfig={refreshConfig}
      revision={revision}
      saver={saver}
    />
  );
}

/** A group as rows, or as its editor when the server sent the key the editor saves. */
export function SectionGroup({
  group,
  entries,
  revision,
  generatorProviders,
  shown,
  triggerView,
  onTriggerViewChange,
  saver,
  refreshConfig,
}: SectionGroupProps) {
  if (group.editor === InstanceEditors.GENERATOR) {
    return (
      <GeneratorGroup
        entries={entries}
        generatorProviders={generatorProviders}
        group={group}
        refreshConfig={refreshConfig}
        revision={revision}
        saver={saver}
        shown={shown}
      />
    );
  }
  if (group.editor === InstanceEditors.TRIGGER_CONDITIONS) {
    return (
      <TriggerGroup
        entries={entries}
        generatorProviders={generatorProviders}
        group={group}
        refreshConfig={refreshConfig}
        revision={revision}
        saver={saver}
        shown={shown}
        triggerView={triggerView}
        onTriggerViewChange={onTriggerViewChange}
      />
    );
  }
  if (group.editor === InstanceEditors.ALLOWED_ACCOUNTS) {
    const accounts = entries.get(InstanceConfigKeys.ALLOWED_ACCOUNTS);
    return accounts === undefined ? null : (
      <AllowedAccounts saver={saver} shown={shown} />
    );
  }
  if (group.editor === InstanceEditors.ALLOWED_PEOPLE) {
    const people = entries.get(InstanceConfigKeys.ALLOWED_USERS);
    return people === undefined ? null : (
      <AllowedPeople saver={saver} shown={shown} />
    );
  }
  const rows = (
    <ConfigGroup
      entries={entries}
      group={group}
      refreshConfig={refreshConfig}
      revision={revision}
      saver={saver}
    />
  );
  const linkFetch =
    group.editor === InstanceEditors.LINK_FETCH
      ? readLinkFetchValue([...entries.values()])
      : undefined;
  if (linkFetch !== undefined) {
    return (
      <LinkFetchEditor
        refreshConfig={refreshConfig}
        saved={{ value: linkFetch.value, revision }}
        saver={saver}
      />
    );
  }
  const attachments =
    group.editor === InstanceEditors.ATTACHMENTS
      ? readAttachmentLimits([...entries.values()])
      : undefined;
  if (attachments !== undefined) {
    return (
      <AttachmentLimitsEditor
        refreshConfig={refreshConfig}
        saved={{ value: attachments.value, revision }}
        saver={saver}
      />
    );
  }
  if (group.editor === InstanceEditors.CONNECTIONS) {
    const linkHosts = readJiraLinkHosts([...entries.values()]);
    return (
      <ConnectionList
        entries={entries}
        jiraLinkHosts={
          linkHosts === undefined ? undefined : (
            <JiraLinkHostsEditor
              refreshConfig={refreshConfig}
              saved={{ value: linkHosts.value, revision }}
              saver={saver}
            />
          )
        }
        saver={saver}
        shown={shown}
      >
        {linkHosts === undefined ? rows : undefined}
      </ConnectionList>
    );
  }
  return rows;
}
