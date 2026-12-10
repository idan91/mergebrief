import { useTranslation } from "react-i18next";

import { Skeleton } from "@web/components/Skeleton";
import type { InstanceSection } from "../types";
import styles from "./ConfigSkeleton.module.scss";

export interface ConfigSkeletonProps {
  section: InstanceSection;
}

/** The sub-tab's groups as shapes while the config is read: a heading where the group has one, a row for each key. */
export function ConfigSkeleton({ section }: ConfigSkeletonProps) {
  const { t } = useTranslation();

  return (
    <Skeleton label={t("instance.loading")}>
      <div className={styles["groups"]}>
        {section.groups.map((group) => (
          <div key={group.id} className={styles["group"]}>
            {group.headingKey === undefined ? undefined : (
              <div className={styles["heading"]}>
                <Skeleton.Rectangle width="10rem" />
              </div>
            )}
            {group.keys.map((configKey) => (
              <div key={configKey} className={styles["row"]}>
                <Skeleton.Rectangle width="60%" />
                <Skeleton.Rectangle width="50%" />
                <Skeleton.Rectangle width="70%" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Skeleton>
  );
}
