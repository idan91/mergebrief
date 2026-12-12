import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconSizes } from "@web/components/Icon/types";
import { Tabs } from "@web/components/Tabs";
import { TabsVariants } from "@web/components/Tabs/types";
import type {
  InstanceSectionId,
  TriggerView,
  SettingsTab,
  SettingsTabId,
} from "../../types";
import styles from "./SettingsTabs.module.scss";

export interface SettingsTabsProps {
  tabs: readonly SettingsTab[];
  active: SettingsTab;
  onSelect: (id: SettingsTabId) => void;
  /** The sub-tab the address names, handed to every panel. */
  section?: InstanceSectionId | undefined;
  onSectionChange?: ((section: InstanceSectionId) => void) | undefined;
  /** The trigger conditions view the address names, for the Instance tab. */
  triggerView?: TriggerView | undefined;
  onTriggerViewChange?: ((view: TriggerView) => void) | undefined;
}

export function SettingsTabs({
  tabs,
  active,
  onSelect,
  section,
  onSectionChange,
  triggerView,
  onTriggerViewChange,
}: SettingsTabsProps) {
  const { t } = useTranslation();
  const ActivePanel = active.Panel;

  if (tabs.length < 2) {
    return (
      <ActivePanel
        active
        namedByRail={false}
        section={section}
        triggerView={triggerView}
        onSectionChange={onSectionChange}
        onTriggerViewChange={onTriggerViewChange}
      />
    );
  }

  function selectById(value: string) {
    const tab = tabs.find((entry) => entry.id === value);
    if (tab !== undefined) {
      onSelect(tab.id);
    }
  }

  return (
    <Tabs
      className={styles["shell"]}
      onValueChange={selectById}
      value={active.id}
      variant={TabsVariants.RAIL}
    >
      <Tabs.List
        className={styles["switcher"]}
        label={t("shell.settingsSections")}
      >
        {tabs.map((tab) => (
          <Tabs.Tab key={tab.id} value={tab.id}>
            <Icon name={tab.icon} size={IconSizes.MD} />
            {t(tab.labelKey)}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {tabs.map((tab) => {
        const shown = tab.id === active.id;
        return (
          <Tabs.Panel key={tab.id} value={tab.id}>
            <tab.Panel
              active={shown}
              namedByRail
              section={section}
              triggerView={triggerView}
              onSectionChange={onSectionChange}
              onTriggerViewChange={onTriggerViewChange}
            />
          </Tabs.Panel>
        );
      })}
    </Tabs>
  );
}
