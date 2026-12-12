import { useTranslation } from "react-i18next";
import type { InstanceConfigKey } from "types";

import { Skeleton } from "@web/components/Skeleton";
import type { InstanceSection } from "../types";
import styles from "./ConfigSkeleton.module.scss";

export interface ConfigSkeletonProps {
  section: InstanceSection;
}

interface ReadOnlyShapesProps {
  keys: readonly InstanceConfigKey[];
}

function ReadOnlyShapes({ keys }: ReadOnlyShapesProps) {
  return keys.map((configKey) => (
    <div key={configKey} className={styles["row"]}>
      <Skeleton.Rectangle width="60%" />
      <Skeleton.Rectangle width="50%" />
      <Skeleton.Rectangle width="70%" />
    </div>
  ));
}

/** The sub-tab's groups as shapes while the config is read: a heading where the group has one, then one list with a row for each key, a label, a hint and a field for each key an Operator edits, and last the list of keys set on the host. */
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
            <div className={styles["list"]}>
              <ReadOnlyShapes keys={group.keys} />
              {group.editedKeys?.map((configKey) => (
                <div key={configKey} className={styles["edited"]}>
                  <div className={styles["text"]}>
                    <Skeleton.Rectangle width="40%" />
                    <Skeleton.Rectangle width="90%" />
                  </div>
                  <Skeleton.Rectangle className={styles["field"]} />
                </div>
              ))}
            </div>
          </div>
        ))}
        {section.hostKeys.length > 0 ? (
          <div className={styles["group"]}>
            <div className={styles["heading"]}>
              <Skeleton.Rectangle width="10rem" />
            </div>
            <div className={styles["list"]}>
              <ReadOnlyShapes keys={section.hostKeys} />
            </div>
          </div>
        ) : undefined}
      </div>
    </Skeleton>
  );
}
