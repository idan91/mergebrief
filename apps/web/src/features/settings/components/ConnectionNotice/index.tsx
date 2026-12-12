// The failing-key band: an in-flow band under the Header, above the version
// notice, that only an Operator sees while a provider key in use is failing.
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { Icon } from "@web/components/Icon";
import { IconNames, IconSizes } from "@web/components/Icon/types";
import { useViewerOperator } from "@web/features/account";
import type { NoticeSurface } from "@web/features/version";
import { CONNECTION_NOTICE_STALE_MS } from "../../consts";
import { useFailingProviders } from "../../hooks/useFailingProviders";
import { nameProvider } from "../../utils";
import styles from "./ConnectionNotice.module.scss";
import { OPEN_CONNECTIONS_SEARCH } from "./consts";

export interface ConnectionNoticeProps {
  /** Which Header the band sits under; it sets the gutter the text aligns to. */
  surface: NoticeSurface;
}

export function ConnectionNotice({ surface }: ConnectionNoticeProps) {
  const { t } = useTranslation();
  const operator = useViewerOperator();
  const failing = useFailingProviders(operator, CONNECTION_NOTICE_STALE_MS);
  const [first] = failing;

  if (!operator || first === undefined) {
    return null;
  }

  const name = nameProvider(first);
  const several = failing.length > 1;
  const lead = several
    ? t("instance.connections.notice.several.lead", { count: failing.length })
    : t("instance.connections.notice.one.lead", { name });
  const detail = several
    ? t("instance.connections.notice.several.detail")
    : t("instance.connections.notice.one.detail", { name });

  return (
    <div
      aria-label={t("instance.connections.notice.regionLabel")}
      className={styles["notice"]}
      data-surface={surface}
      data-testid="connection-notice"
      role="status"
    >
      <div className={styles["inner"]}>
        <Icon
          className={styles["mark"]}
          name={IconNames.WARNING}
          size={IconSizes.LG}
        />
        <p className={styles["text"]}>
          <strong className={styles["lead"]}>{lead}</strong>{" "}
          <span>{detail}</span>
        </p>
        <Link
          className={styles["link"]}
          search={OPEN_CONNECTIONS_SEARCH}
          to="/settings"
        >
          {t("instance.connections.notice.open")}
        </Link>
      </div>
    </div>
  );
}
