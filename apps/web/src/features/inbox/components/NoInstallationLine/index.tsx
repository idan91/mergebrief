import { useTranslation } from "react-i18next";

import styles from "./NoInstallationLine.module.scss";

export interface NoInstallationLineProps {
  /** The App's new-installation page; absent when the instance published none. */
  installUrl: string | undefined;
}

/** One quiet line in the Inbox overview when GitHub shows the viewer no installation. */
export function NoInstallationLine({ installUrl }: NoInstallationLineProps) {
  const { t } = useTranslation();

  return (
    <p className={styles["line"]} data-testid="no-installation">
      {t("home.noInstallation.line")}
      {installUrl === undefined ? null : (
        <>
          {" "}
          <a className={styles["install"]} href={installUrl}>
            {t("home.noInstallation.install")}
          </a>
        </>
      )}
    </p>
  );
}
