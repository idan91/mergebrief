import { useTranslation } from "react-i18next";

import { InlineCodeText } from "@web/components/InlineCodeText";
import { FoldedNote } from "../FoldedNote";

export interface UnexplainedGroupsProps {
  titles: readonly string[];
}

export function UnexplainedGroups({ titles }: UnexplainedGroupsProps) {
  const { t } = useTranslation();

  return (
    <FoldedNote
      label={t("explanation.page.unexplained", { count: titles.length })}
    >
      {titles.map((title, index) => (
        <li key={`${index}:${title}`}>
          <InlineCodeText text={title} />
        </li>
      ))}
    </FoldedNote>
  );
}
