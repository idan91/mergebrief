import { useTranslation } from "react-i18next";

import { Tabs } from "@web/components/Tabs";
import { InstanceSectionIds, type SettingsPanelProps } from "../../types";
import { isInstanceSectionId } from "../../utils";
import { ConfigRefused } from "./ConfigRefused";
import { SectionBody } from "./SectionBody";
import { SpendSection } from "./SpendSection";
import { INSTANCE_SECTIONS } from "./consts";
import { useInstancePanelFacade } from "./useInstancePanelFacade";
import styles from "./InstancePanel.module.scss";

/** Every Instance config key on five sub-tabs, read-only; the address names the open one. */
export function InstancePanel({
  active,
  section,
  onSectionChange,
}: SettingsPanelProps) {
  const { t } = useTranslation();
  const { entries, failed, refused, retrying, retry } =
    useInstancePanelFacade(active);
  const shown = section ?? InstanceSectionIds.OVERVIEW;
  const spendSectionId =
    shown === InstanceSectionIds.OVERVIEW ? shown : undefined;

  if (refused) {
    return <ConfigRefused />;
  }

  function selectSection(value: string): void {
    if (isInstanceSectionId(value)) {
      onSectionChange?.(value);
    }
  }

  return (
    <Tabs value={shown} onValueChange={selectSection}>
      <Tabs.List
        className={styles["sections"]}
        label={t("instance.sections.label")}
      >
        {INSTANCE_SECTIONS.map((entry) => (
          <Tabs.Tab key={entry.id} value={entry.id}>
            {t(entry.labelKey)}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {INSTANCE_SECTIONS.map((entry) => (
        <Tabs.Panel key={entry.id} value={entry.id}>
          <div className={styles["section"]}>
            {entry.id === spendSectionId ? (
              <SpendSection active={active} />
            ) : undefined}
            <SectionBody
              entries={entries}
              failed={failed}
              retrying={retrying}
              section={entry}
              onRetry={retry}
            />
          </div>
        </Tabs.Panel>
      ))}
    </Tabs>
  );
}
