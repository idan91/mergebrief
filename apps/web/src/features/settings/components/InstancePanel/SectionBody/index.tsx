import { useCallback, useState } from "react";
import { Trans } from "react-i18next";
import { InstanceConfigKeys, type InstanceConfigKey } from "types";

import { CONFIG_FILE } from "@web/utils/instance-config";
import type { InstanceConfigEntry } from "../../../types";
import { AllowedAccounts } from "../AllowedAccounts";
import { AllowedPeople } from "../AllowedPeople";
import { ConfigFailure } from "../ConfigFailure";
import { ConfigGroup } from "../ConfigGroup";
import { ConfigSkeleton } from "../ConfigSkeleton";
import { useHandedOffFocus } from "../hooks/useHandedOffFocus";
import type { SettingSaver } from "../setting-save/types";
import {
  InstanceEditors,
  type InstanceGroup,
  type InstanceSection,
} from "../types";
import styles from "./SectionBody.module.scss";

export interface SectionBodyProps {
  section: InstanceSection;
  /** Absent until the config is read. */
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry> | undefined;
  failed: boolean;
  retrying: boolean;
  /** This sub-tab is the one shown; an editor reads its own data only then. */
  shown: boolean;
  /** The panel's one save, for the groups an Operator edits here. */
  saver: SettingSaver;
  onRetry: () => void;
}

export interface SectionGroupProps {
  group: InstanceGroup;
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry>;
  shown: boolean;
  saver: SettingSaver;
}

/** A group as rows, or as its editor when the server sent the key the editor saves. */
function SectionGroup({ group, entries, shown, saver }: SectionGroupProps) {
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
  return <ConfigGroup entries={entries} group={group} />;
}

/** One sub-tab's groups, or their shapes, or the failed read's retry; a retry that brings the rows hands focus to them. */
export function SectionBody({
  section,
  entries,
  failed,
  retrying,
  shown,
  saver,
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
  if (entries === undefined) {
    return <ConfigSkeleton section={section} />;
  }

  return (
    <div ref={bodyRef} className={styles["body"]} tabIndex={-1}>
      {section.groups.map((group) => (
        <SectionGroup
          key={group.id}
          entries={entries}
          group={group}
          saver={saver}
          shown={shown}
        />
      ))}
      <p className={styles["note"]}>
        <Trans
          components={[
            <code key="file" className={styles["file"]}>
              {CONFIG_FILE}
            </code>,
          ]}
          i18nKey="instance.readOnly"
        />
      </p>
    </div>
  );
}
