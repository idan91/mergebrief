import { useCallback, useState } from "react";
import {
  InstanceConfigKeys,
  type InstanceConfigKey,
  type Provider,
} from "types";

import type { UnknownValue } from "@web/utils/open-enum/types";
import type { InstanceConfigEntry, TriggerView } from "../../../types";
import { AllowedAccounts } from "../AllowedAccounts";
import { AllowedPeople } from "../AllowedPeople";
import { AttachmentLimitsEditor } from "../AttachmentLimitsEditor";
import { readAttachmentLimits } from "../AttachmentLimitsEditor/utils";
import { ConfigFailure } from "../ConfigFailure";
import { ConfigGroup } from "../ConfigGroup";
import { ConfigSkeleton } from "../ConfigSkeleton";
import { ConnectionList } from "../ConnectionList";
import { GeneratorForm } from "../GeneratorForm";
import { readGeneratorChoice } from "../GeneratorForm/utils";
import { HostSettings } from "../HostSettings";
import { JiraLinkHostsEditor } from "../JiraLinkHostsEditor";
import { readJiraLinkHosts } from "../JiraLinkHostsEditor/utils";
import { LinkFetchEditor } from "../LinkFetchEditor";
import { readLinkFetchValue } from "../LinkFetchEditor/utils";
import { TrackerList } from "../TrackerList";
import { useHandedOffFocus } from "../hooks/useHandedOffFocus";
import type { SettingSaver } from "../setting-save/types";
import { TriggerConditions } from "../TriggerConditions";
import {
  InstanceEditors,
  type InstanceGroup,
  type InstanceSection,
} from "../types";
import { listGroupLeftovers, listPresentKeys } from "../utils";
import styles from "./SectionBody.module.scss";

export interface SectionBodyProps {
  section: InstanceSection;
  /** Absent until the config is read. */
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry> | undefined;
  /** The Instance settings revision the read is at; absent until the config is read. */
  revision: string | undefined;
  /** The providers this instance runs, in picker order. */
  generatorProviders: readonly (Provider | UnknownValue)[];
  failed: boolean;
  retrying: boolean;
  /** This sub-tab is the one shown; an editor reads its own data only then. */
  shown: boolean;
  /** The trigger conditions view the address names. */
  triggerView: TriggerView | undefined;
  onTriggerViewChange: ((view: TriggerView) => void) | undefined;
  /** The panel's one save, for the groups an Operator edits here. */
  saver: SettingSaver;
  /** Reads the config again; false when the read failed. */
  refreshConfig: () => Promise<boolean>;
  onRetry: () => void;
}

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

/** The keys the generator form saves, in row order. */
const GENERATOR_FORM_KEY_LIST: readonly InstanceConfigKey[] = [
  InstanceConfigKeys.PROVIDER,
  InstanceConfigKeys.MODEL,
  InstanceConfigKeys.EFFORT,
];

const GENERATOR_FORM_KEYS: ReadonlySet<InstanceConfigKey> = new Set(
  GENERATOR_FORM_KEY_LIST,
);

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
  const formLeftovers = listGroupLeftovers(GENERATOR_FORM_KEY_LIST, entries);
  return (
    <ConfigGroup
      entries={entries}
      group={{ ...group, keys: rest }}
      lead={
        <GeneratorForm
          leftovers={formLeftovers}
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
          leftover={block.leftover}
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
function SectionGroup({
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
      <AllowedAccounts
        leftover={accounts.leftover}
        saver={saver}
        shown={shown}
      />
    );
  }
  if (group.editor === InstanceEditors.ALLOWED_PEOPLE) {
    const people = entries.get(InstanceConfigKeys.ALLOWED_USERS);
    return people === undefined ? null : (
      <AllowedPeople leftover={people.leftover} saver={saver} shown={shown} />
    );
  }
  if (group.editor === InstanceEditors.TRACKERS) {
    return (
      <TrackerList
        saver={saver}
        shown={shown}
        siblingRepos={entries.get(InstanceConfigKeys.SIBLING_REPOS)}
        trackers={entries.get(InstanceConfigKeys.TRACKERS)}
      />
    );
  }
  const leftovers = listGroupLeftovers(group.keys, entries);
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
        leftovers={leftovers}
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
        leftovers={leftovers}
        refreshConfig={refreshConfig}
        saved={{ value: attachments.value, revision }}
        saver={saver}
      />
    );
  }
  if (group.editor === InstanceEditors.CONNECTIONS) {
    const linkHosts = readJiraLinkHosts([...entries.values()]);
    return (
      <ConnectionList entries={entries} saver={saver} shown={shown}>
        {linkHosts === undefined ? (
          rows
        ) : (
          <JiraLinkHostsEditor
            leftovers={leftovers}
            refreshConfig={refreshConfig}
            saved={{ value: linkHosts.value, revision }}
            saver={saver}
          />
        )}
      </ConnectionList>
    );
  }
  return rows;
}

/** One sub-tab's groups over the keys set on the host, or their shapes, or the failed read's retry; a retry that brings the rows hands focus to them. */
export function SectionBody({
  section,
  entries,
  revision,
  generatorProviders,
  failed,
  retrying,
  shown,
  triggerView,
  onTriggerViewChange,
  saver,
  refreshConfig,
  onRetry,
}: SectionBodyProps) {
  const [focusHandedOff, setFocusHandedOff] = useState(false);
  const handOffFocus = useCallback(() => {
    setFocusHandedOff(true);
  }, []);
  const clearFocusHandOff = useCallback(() => {
    setFocusHandedOff(false);
  }, []);
  const bodyRef = useHandedOffFocus<HTMLDivElement>(
    focusHandedOff,
    clearFocusHandOff,
  );

  if (failed) {
    return (
      <ConfigFailure
        pending={retrying}
        onFocusHandOff={handOffFocus}
        onRetry={onRetry}
      />
    );
  }
  if (entries === undefined || revision === undefined) {
    return <ConfigSkeleton section={section} />;
  }
  const hostRows = listPresentKeys(section.hostKeys, entries);

  return (
    <div ref={bodyRef} className={styles["body"]} tabIndex={-1}>
      {section.groups.map((group) => (
        <SectionGroup
          key={group.id}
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
      ))}
      {hostRows.length > 0 ? <HostSettings rows={hostRows} /> : undefined}
    </div>
  );
}
