import type { ReactNode } from "react";
import { Trans } from "react-i18next";

import { Badge } from "@web/components/Badge";
import type { ConnectionRowView } from "../../connections/types";
import { ProviderMark } from "../../ProviderMark";
import styles from "./ConnectionRow.module.scss";

export interface ConnectionRowProps {
  view: ConnectionRowView;
  /** The row's action; absent for a credential only the host sets, whose row keeps the space. */
  action?: ReactNode;
  /** What sits under the row: its form while open, and a setting that belongs to the service. */
  children?: ReactNode;
}

/** One Connection: its mark, name and aside on the first line, what it holds on the second, its badge, and its action. A row grows when its text wraps. */
export function ConnectionRow({ view, action, children }: ConnectionRowProps) {
  const detailTone = view.refused ? "refused" : undefined;
  const actions = action === undefined ? "none" : undefined;

  return (
    <li className={styles["item"]}>
      <div className={styles["row"]} data-actions={actions}>
        <ProviderMark name={view.mark} />
        <div className={styles["text"]}>
          <p className={styles["title"]}>
            <span className={styles["name"]}>{view.name}</span>
            {view.aside === undefined ? undefined : (
              <span className={styles["aside"]}>
                <span className={styles["chip"]}>{view.aside}</span>
              </span>
            )}
          </p>
          <p className={styles["detail"]} data-tone={detailTone}>
            {view.hostVariable === undefined ? (
              view.detail
            ) : (
              <Trans
                components={[
                  <code key="variable" className={styles["variable"]}>
                    {view.hostVariable}
                  </code>,
                ]}
                i18nKey={view.variableLineKey}
                values={{ name: view.name }}
              />
            )}
          </p>
        </div>
        {view.badge === undefined ? (
          <span />
        ) : (
          <Badge className={styles["badge"]} color={view.badgeColor}>
            {view.badge}
          </Badge>
        )}
        <div className={styles["action"]}>{action}</div>
      </div>
      {children}
    </li>
  );
}
