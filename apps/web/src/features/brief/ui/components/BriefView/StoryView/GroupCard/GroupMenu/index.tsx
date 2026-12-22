import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { IconButton } from "@web/components/IconButton";
import { Menu } from "@web/components/Menu";
import type { AskQuestion } from "../types";
import styles from "./GroupMenu.module.scss";

export interface GroupMenuProps {
  groupId: string;
  headingId: string;
  askQuestion: AskQuestion;
}

export function GroupMenu({ groupId, headingId, askQuestion }: GroupMenuProps) {
  const { t } = useTranslation();
  const trigger = useRef<HTMLButtonElement>(null);

  function ask() {
    if (trigger.current) {
      askQuestion(groupId, trigger.current);
    }
  }

  return (
    <Menu placement="bottom-end">
      <Menu.Trigger>
        <IconButton
          ref={trigger}
          className={styles["trigger"]}
          aria-describedby={headingId}
          label={t("brief.group.more")}
        >
          <Icon name={IconNames.DOTS_THREE} size={IconSizes.LG} />
        </IconButton>
      </Menu.Trigger>
      <Menu.Content>
        <Menu.Item onSelect={ask}>{t("brief.group.ask")}</Menu.Item>
      </Menu.Content>
    </Menu>
  );
}
