import { useId } from "react";
import { useTranslation } from "react-i18next";

import { LinkButton } from "@web/components/LinkButton";
import { ConfigRow } from "../ConfigRow";
import { KnobNumberRow } from "./KnobNumberRow";
import { KnobSwitchRow } from "./KnobSwitchRow";
import { AdvancedRowKinds, type AdvancedRow } from "./types";
import {
  useAdvancedSettingsFacade,
  type AdvancedSettingsOptions,
} from "./useAdvancedSettingsFacade";
import styles from "./AdvancedSettings.module.scss";

export type AdvancedSettingsProps = AdvancedSettingsOptions;

interface AdvancedRowViewProps {
  row: AdvancedRow;
  busy: boolean;
}

function AdvancedRowView({ row, busy }: AdvancedRowViewProps) {
  if (row.kind === AdvancedRowKinds.NUMBER) {
    return (
      <KnobNumberRow
        busy={busy}
        leftover={row.entry.leftover}
        row={row.row}
        spec={row.spec}
      />
    );
  }
  if (row.kind === AdvancedRowKinds.SWITCH) {
    return (
      <KnobSwitchRow
        busy={busy}
        leftover={row.entry.leftover}
        row={row.row}
        spec={row.spec}
      />
    );
  }
  return (
    <dl className={styles["readOnly"]}>
      <ConfigRow configKey={row.configKey} entry={row.entry} />
    </dl>
  );
}

/** The advanced rows, opened in place by a link that says how many it opens. */
export function AdvancedSettings(props: AdvancedSettingsProps) {
  const { t } = useTranslation();
  const regionId = useId();
  const noteId = useId();
  const advanced = useAdvancedSettingsFacade(props);

  return (
    <div className={styles["advanced"]}>
      <div className={styles["bar"]}>
        <LinkButton
          aria-controls={advanced.expanded ? regionId : undefined}
          aria-describedby={advanced.held ? noteId : undefined}
          aria-expanded={advanced.expanded}
          className={styles["toggle"]}
          disabled={advanced.held}
          onClick={advanced.toggle}
        >
          {advanced.expanded
            ? t("instance.knobs.advanced.hide")
            : t("instance.knobs.advanced.show", { count: advanced.count })}
        </LinkButton>
        {advanced.held ? (
          <p className={styles["note"]} id={noteId}>
            {t("instance.knobs.advanced.held")}
          </p>
        ) : undefined}
      </div>
      {advanced.expanded ? (
        <div className={styles["rows"]} id={regionId}>
          {advanced.rows.map((row) => (
            <AdvancedRowView
              key={row.configKey}
              busy={advanced.busy}
              row={row}
            />
          ))}
        </div>
      ) : undefined}
    </div>
  );
}
