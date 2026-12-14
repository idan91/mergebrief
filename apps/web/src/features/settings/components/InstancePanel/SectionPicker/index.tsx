import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Badge, BadgeColors } from "@web/components/Badge";
import { Dropdown } from "@web/components/Dropdown";
import { Icon } from "@web/components/Icon";
import { InstanceSectionIds, type InstanceSectionId } from "../../../types";
import { INSTANCE_SECTIONS } from "../consts";
import { FailingBadge } from "../FailingBadge";
import styles from "./SectionPicker.module.scss";

export interface SectionPickerProps {
  section: InstanceSectionId;
  failingCount: number;
  onChange: (value: string) => void;
}

export function SectionPicker({
  section,
  failingCount,
  onChange,
}: SectionPickerProps) {
  const { t } = useTranslation();
  const labelId = useId();
  const label = t("instance.sections.label");
  const current = INSTANCE_SECTIONS.find((entry) => entry.id === section);
  const badge =
    failingCount > 0 ? <FailingBadge count={failingCount} /> : undefined;

  return (
    <div className={styles["picker"]}>
      <span className="sr-only" id={labelId}>
        {label}
      </span>
      <Dropdown value={section} onValueChange={onChange}>
        <Dropdown.FieldTrigger
          labelId={labelId}
          placeholder={label}
          glyph={current && <Icon name={current.icon} />}
        >
          {current && t(current.labelKey)}
        </Dropdown.FieldTrigger>
        <Dropdown.Content label={label}>
          {INSTANCE_SECTIONS.map((entry) => (
            <Dropdown.Item
              key={entry.id}
              value={entry.id}
              glyph={<Icon name={entry.icon} />}
            >
              {t(entry.labelKey)}
              {entry.id === InstanceSectionIds.CONNECTIONS ? badge : null}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown>
      {failingCount > 0 ? (
        <Badge color={BadgeColors.NEGATIVE}>
          {t("instance.connections.notice.several.lead", {
            count: failingCount,
          })}
        </Badge>
      ) : null}
    </div>
  );
}
