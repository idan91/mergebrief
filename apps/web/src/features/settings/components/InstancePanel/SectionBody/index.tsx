import { useCallback, useState } from "react";
import type { InstanceConfigKey, Provider } from "types";

import type { UnknownValue } from "@web/utils/open-enum/types";
import {
  InstanceSectionIds,
  type InstanceConfigEntry,
  type TriggerView,
} from "../../../types";
import { ExplanationPolicyEditor } from "../ExplanationPolicyEditor";
import { ConfigFailure } from "../ConfigFailure";
import { ConfigSkeleton } from "../ConfigSkeleton";
import {
  readGeneratorChoice,
  readProviderAddress,
} from "../GeneratorForm/utils";
import { HostSettings } from "../HostSettings";
import { useHandedOffFocus } from "../hooks/useHandedOffFocus";
import type { SettingSaver } from "../setting-save/types";
import type { InstanceSection } from "../types";
import { listPresentKeys } from "../utils";
import { SectionGroup } from "./SectionGroup";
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
  /** The viewer asked for the config read again. */
  retried: boolean;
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

/** One sub-tab's groups over the keys set on the host, or their shapes, or the failed read's retry; a retry that brings the rows hands focus to them. */
export function SectionBody({
  section,
  entries,
  revision,
  generatorProviders,
  failed,
  retrying,
  retried,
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
        retried={retried}
        onFocusHandOff={handOffFocus}
        onRetry={onRetry}
      />
    );
  }
  if (entries === undefined || revision === undefined) {
    return <ConfigSkeleton section={section} />;
  }
  const generation = section.id === InstanceSectionIds.GENERATION;
  const generator = generation
    ? readGeneratorChoice([...entries.values()])?.value
    : undefined;
  const providerAddress = readProviderAddress([...entries.values()]);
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
      {generation ? (
        <ExplanationPolicyEditor
          revision={revision}
          generator={generator}
          generatorProviders={generatorProviders}
          providerAddress={providerAddress}
          refreshConfig={refreshConfig}
          saver={saver}
          shown={shown}
        />
      ) : undefined}
      {hostRows.length > 0 ? <HostSettings rows={hostRows} /> : undefined}
    </div>
  );
}
