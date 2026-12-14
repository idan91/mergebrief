import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { TabsVariants } from "@web/components/Tabs/types";
import { Tabs } from "@web/components/Tabs";
import { InstanceSectionIds, type SettingsPanelProps } from "../../types";
import { isInstanceSectionId } from "../../utils";
import { ConfigRefused } from "./ConfigRefused";
import { FailingBadge } from "./FailingBadge";
import { LeftoverNotice } from "./LeftoverNotice";
import { PassphraseDialog } from "./PassphraseDialog";
import { SectionPicker } from "./SectionPicker";
import { SectionBody } from "./SectionBody";
import { SignInDialog } from "./SignInDialog";
import { SpendSection } from "./SpendSection";
import { INSTANCE_SECTIONS } from "./consts";
import { useInstancePanelFacade } from "./useInstancePanelFacade";
import styles from "./InstancePanel.module.scss";

/** Every Instance config key on five sub-tabs; the address names the open one. An Operator changes the daily cap on Overview, who may sign in on Access and the draft wait on Generation, behind the dialogs a save may need first. A band above the sub-tabs names the config file lines no longer read. */
export function InstancePanel({
  active,
  section,
  onSectionChange,
  triggerView,
  onTriggerViewChange,
}: SettingsPanelProps) {
  const { t } = useTranslation();
  const {
    entries,
    narrow,
    hydrated,
    attachSelector,
    generatorProviders,
    revision,
    refreshConfig,
    leftovers,
    failingCount,
    failed,
    refused,
    retrying,
    retried,
    retry,
    saver,
    signInFlow,
    passphraseFlow,
    continueWithGitHub,
    submitPassphrase,
    cancelSave,
  } = useInstancePanelFacade(active);
  const shown = section ?? InstanceSectionIds.OVERVIEW;
  const hasLeftovers =
    leftovers.lines.length > 0 || leftovers.variables.length > 0;
  const spendSectionId =
    shown === InstanceSectionIds.OVERVIEW ? shown : undefined;
  const connectionsBadge =
    failingCount > 0 ? <FailingBadge count={failingCount} /> : undefined;

  if (refused) {
    return <ConfigRefused takesFocus={retried} />;
  }

  function selectSection(value: string): void {
    if (isInstanceSectionId(value)) {
      onSectionChange?.(value);
    }
  }

  return (
    <>
      {hasLeftovers ? (
        <div className={styles["notice"]}>
          <LeftoverNotice
            lines={leftovers.lines}
            variables={leftovers.variables}
          />
        </div>
      ) : undefined}
      <Tabs
        className={styles["navigation"]}
        variant={TabsVariants.RAIL}
        value={shown}
        onValueChange={selectSection}
      >
        <div
          className={styles["selector"]}
          key={narrow ? "picker" : "tabs"}
          ref={attachSelector}
          data-hydrating={!hydrated || undefined}
        >
          {narrow || !hydrated ? (
            <div className={styles["pickerSlot"]}>
              <SectionPicker
                section={shown}
                failingCount={failingCount}
                onChange={selectSection}
              />
            </div>
          ) : null}
          {!narrow ? (
            <Tabs.List
              className={styles["sections"]}
              label={t("instance.sections.label")}
            >
              {INSTANCE_SECTIONS.map((entry) => (
                <Tabs.Tab
                  key={entry.id}
                  badge={
                    entry.id === InstanceSectionIds.CONNECTIONS
                      ? connectionsBadge
                      : undefined
                  }
                  value={entry.id}
                >
                  <Icon name={entry.icon} />
                  {t(entry.labelKey)}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          ) : null}
        </div>
        {INSTANCE_SECTIONS.map((entry) => (
          <Tabs.Panel
            regionLabel={narrow ? t(entry.labelKey) : undefined}
            className={styles["panel"]}
            key={entry.id}
            value={entry.id}
          >
            <div className={styles["section"]}>
              {entry.id === spendSectionId ? (
                <SpendSection active={active} />
              ) : undefined}
              <SectionBody
                entries={entries}
                failed={failed}
                generatorProviders={generatorProviders}
                refreshConfig={refreshConfig}
                retried={retried}
                retrying={retrying}
                revision={revision}
                saver={saver}
                section={entry}
                shown={active && entry.id === shown}
                triggerView={triggerView}
                onRetry={retry}
                onTriggerViewChange={onTriggerViewChange}
              />
            </div>
          </Tabs.Panel>
        ))}
      </Tabs>
      <SignInDialog
        flow={signInFlow}
        onCancel={cancelSave}
        onContinue={continueWithGitHub}
      />
      <PassphraseDialog
        flow={passphraseFlow}
        onCancel={cancelSave}
        onSubmit={submitPassphrase}
      />
    </>
  );
}
