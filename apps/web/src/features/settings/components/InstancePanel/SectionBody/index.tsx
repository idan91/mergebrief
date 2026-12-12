import { useCallback, useState } from "react";
import { Trans } from "react-i18next";
import type { InstanceConfigKey } from "types";

import { CONFIG_FILE } from "@web/utils/instance-config";
import type { InstanceConfigEntry } from "../../../types";
import { ConfigFailure } from "../ConfigFailure";
import { ConfigGroup } from "../ConfigGroup";
import { ConfigSkeleton } from "../ConfigSkeleton";
import { useHandedOffFocus } from "../hooks/useHandedOffFocus";
import type { InstanceSection } from "../types";
import styles from "./SectionBody.module.scss";

export interface SectionBodyProps {
  section: InstanceSection;
  /** Absent until the config is read. */
  entries: ReadonlyMap<InstanceConfigKey, InstanceConfigEntry> | undefined;
  failed: boolean;
  retrying: boolean;
  onRetry: () => void;
}

/** One sub-tab's groups, or their shapes, or the failed read's retry; a retry that brings the rows hands focus to them. */
export function SectionBody({
  section,
  entries,
  failed,
  retrying,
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
        <ConfigGroup key={group.id} entries={entries} group={group} />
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
