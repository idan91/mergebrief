import { formatDisplayPath } from "brief-core/hidden-chars";
import { useTranslation } from "react-i18next";

import { ScreenReaderOnly } from "@web/components/ScreenReaderOnly";
import { commentLineRange, type LineCommentAnchor } from "../../utils/comments";
import styles from "./CommentLineLocation.module.scss";

export interface CommentLineLocationProps {
  anchor: LineCommentAnchor;
}

export function CommentLineLocation({ anchor }: CommentLineLocationProps) {
  const { t } = useTranslation();
  const file = formatDisplayPath(anchor.file);
  const range = commentLineRange(t, anchor);
  return (
    <span className={styles["location"]}>
      <ScreenReaderOnly>{file} · </ScreenReaderOnly>
      {range}
    </span>
  );
}
