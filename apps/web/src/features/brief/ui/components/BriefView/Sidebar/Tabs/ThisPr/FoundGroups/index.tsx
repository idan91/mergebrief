import type { GroupView } from "../../../../../../../model/utils/view-model";
import { GroupRow, type GroupRowProps } from "../GroupRow";
import styles from "./FoundGroups.module.scss";

export interface FoundGroupsProps extends Omit<GroupRowProps, "group"> {
  groups: readonly GroupView[];
}

/** The change groups a search found, drawn as This PR draws them. */
export function FoundGroups({ groups, ...row }: FoundGroupsProps) {
  return (
    <ul className={styles["found"]}>
      {groups.map((group) => (
        <li key={group.id}>
          <GroupRow {...row} group={group} />
        </li>
      ))}
    </ul>
  );
}
